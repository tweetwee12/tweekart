import "server-only";
import { createHash } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { imageSearchConfig as cfg } from "./config";
import { embedBatch, serviceInfo } from "./client";

/**
 * Catalogue image indexing for search by photo (migration 095).
 *
 *   1. image_index_queue  — products whose images may have changed (DB triggers;
 *                           a backfill enqueues every eligible product)
 *   2. syncProducts()     — turns each queued product into the exact set of rows
 *                           it should have: pending rows for new images, rows
 *                           deleted for images or products that are gone
 *   3. processPending()   — fetches image bytes from the allowed storage host,
 *                           skips anything already embedded with the same bytes
 *                           (sha256), embeds the rest in batches, retries
 *                           failures with backoff up to MAX_ATTEMPTS
 *
 * Everything is state in the database, so any run can stop at any point and
 * the next one carries on (cron, admin button or the CLI worker).
 */

const MAX_PRODUCT_IMAGES = 4;
const MAX_VARIANT_IMAGES = 2;
const MAX_ATTEMPTS = 5;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const EMBED_BATCH = 16;

type Row = { id: number; product_id: string; variant_id: string | null; image_url: string; attempts: number };

export type IndexerStats = {
  version: string;
  queued_synced: number;
  rows_added: number;
  rows_removed: number;
  embedded: number;
  reused: number;
  failed: number;
  remaining_queue: number;
  /** Never attempted yet. */
  remaining_pending: number;
  /** Failed, waiting for a later retry (backoff). Not counted as "to do now". */
  retrying: number;
};

/** Register (or confirm) this model version with the service's actual dims, and build its vector index. */
export async function registerModel(): Promise<{ ok: true; dims: number } | { ok: false; reason: string }> {
  const info = await serviceInfo();
  if (!info.ok) return { ok: false, reason: `service_${info.code}` };
  if (info.version !== cfg.modelVersion) return { ok: false, reason: `version_mismatch: service=${info.version} site=${cfg.modelVersion}` };
  const sb = supabaseAdmin();
  const { data: existing } = await sb.from("image_index_models").select("dims, revision, model_name").eq("version", info.version).maybeSingle();
  const ex = existing as { dims: number | null; revision: string; model_name: string } | null;
  if (ex && (ex.dims !== info.dims || ex.revision !== info.revision || ex.model_name !== info.model_name)) {
    // Same version tag, different embedding space: refuse rather than mix.
    return { ok: false, reason: "version_reused_for_a_different_model" };
  }
  if (!ex) {
    const { error } = await sb.from("image_index_models").insert({
      version: info.version,
      model_name: info.model_name,
      revision: info.revision,
      dims: info.dims,
      preprocessing: info.preprocessing
    });
    if (error) return { ok: false, reason: error.message };
  }
  const { error: idxErr } = await sb.rpc("image_index_ensure_vector_index", { p_version: info.version });
  if (idxErr) return { ok: false, reason: idxErr.message };
  return { ok: true, dims: info.dims };
}

/** Put every product that should be searchable on the queue (resumable backfill). */
export async function enqueueAll(): Promise<number> {
  const sb = supabaseAdmin();
  let from = 0;
  let total = 0;
  for (;;) {
    const { data, error } = await sb
      .from("products")
      .select("id")
      .eq("approval_status", "approved")
      .eq("b2c_available", true)
      .order("id")
      .range(from, from + 999);
    if (error) throw error;
    const ids = ((data ?? []) as Array<{ id: string }>).map(r => ({ product_id: r.id }));
    if (ids.length === 0) break;
    const { error: qErr } = await sb.from("image_index_queue").upsert(ids, { onConflict: "product_id" });
    if (qErr) throw qErr;
    total += ids.length;
    from += 1000;
  }
  return total;
}

/** Make each product's rows match its current images (and eligibility). */
async function syncProducts(productIds: string[]): Promise<{ added: number; removed: number }> {
  if (productIds.length === 0) return { added: 0, removed: 0 };
  const sb = supabaseAdmin();
  const [{ data: products }, { data: variants }, { data: rows }] = await Promise.all([
    sb.from("products").select("id, images, approval_status, b2c_available").in("id", productIds),
    sb.from("product_variants").select("id, product_id, images").in("product_id", productIds),
    sb.from("product_image_embeddings").select("id, product_id, variant_id, image_url").eq("model_version", cfg.modelVersion).in("product_id", productIds)
  ]);

  // Indexed while approved for B2C; stock and visibility are checked at search
  // time instead, so a restock does not have to wait for re-indexing.
  const desired = new Map<string, { product_id: string; variant_id: string | null; image_url: string; image_position: number }>();
  const key = (p: string, v: string | null, u: string) => `${p}|${v ?? ""}|${u}`;
  for (const p of (products ?? []) as Array<{ id: string; images: string[] | null; approval_status: string; b2c_available: boolean }>) {
    if (p.approval_status !== "approved" || !p.b2c_available) continue;
    (p.images ?? []).filter(isAllowedImageUrl).slice(0, MAX_PRODUCT_IMAGES).forEach((u, i) => {
      desired.set(key(p.id, null, u), { product_id: p.id, variant_id: null, image_url: u, image_position: i });
    });
  }
  const eligible = new Set([...desired.values()].map(d => d.product_id));
  for (const v of (variants ?? []) as Array<{ id: string; product_id: string; images: string[] | null }>) {
    if (!eligible.has(v.product_id)) continue;
    (v.images ?? []).filter(isAllowedImageUrl).slice(0, MAX_VARIANT_IMAGES).forEach((u, i) => {
      desired.set(key(v.product_id, v.id, u), { product_id: v.product_id, variant_id: v.id, image_url: u, image_position: i });
    });
  }

  const have = new Map(((rows ?? []) as Array<{ id: number; product_id: string; variant_id: string | null; image_url: string }>).map(r => [key(r.product_id, r.variant_id, r.image_url), r.id]));
  const toAdd = [...desired.entries()].filter(([k]) => !have.has(k)).map(([, d]) => ({ ...d, model_version: cfg.modelVersion }));
  const toRemove = [...have.entries()].filter(([k]) => !desired.has(k)).map(([, id]) => id);

  if (toAdd.length) {
    const { error } = await sb.from("product_image_embeddings").insert(toAdd);
    if (error) throw error;
  }
  for (let i = 0; i < toRemove.length; i += 500) {
    const { error } = await sb.from("product_image_embeddings").delete().in("id", toRemove.slice(i, i + 500));
    if (error) throw error;
  }
  return { added: toAdd.length, removed: toRemove.length };
}

/** Sync up to `limit` queued products, then take them off the queue. */
async function drainQueue(limit: number): Promise<{ synced: number; added: number; removed: number }> {
  const sb = supabaseAdmin();
  const { data } = await sb.from("image_index_queue").select("product_id, queued_at").order("queued_at").limit(limit);
  const batch = (data ?? []) as Array<{ product_id: string; queued_at: string }>;
  if (batch.length === 0) return { synced: 0, added: 0, removed: 0 };
  const r = await syncProducts(batch.map(b => b.product_id));
  // Only remove entries that were not re-queued while we worked.
  for (const b of batch) {
    await sb.from("image_index_queue").delete().eq("product_id", b.product_id).lte("queued_at", b.queued_at);
  }
  return { synced: batch.length, ...r };
}

export function isAllowedImageUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && cfg.allowedImageHosts.includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function fetchImage(url: string): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; code: string }> {
  if (!isAllowedImageUrl(url)) return { ok: false, code: "host_not_allowed" };
  try {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), cache: "no-store" });
    if (res.status >= 300 && res.status < 400) return { ok: false, code: "redirect_refused" };
    if (!res.ok) return { ok: false, code: `http_${res.status}` };
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > MAX_IMAGE_BYTES) return { ok: false, code: "too_large" };
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > MAX_IMAGE_BYTES) return { ok: false, code: "too_large" };
    return { ok: true, bytes: buf };
  } catch (e) {
    return { ok: false, code: (e as Error)?.name === "TimeoutError" ? "fetch_timeout" : "fetch_failed" };
  }
}

const backoffMinutes = (attempts: number) => Math.min(24 * 60, 2 ** attempts * 5);

/** Embed up to `limit` pending/failed rows that are due. */
async function processPending(limit: number): Promise<{ embedded: number; reused: number; failed: number }> {
  const sb = supabaseAdmin();
  const { data } = await sb
    .from("product_image_embeddings")
    .select("id, product_id, variant_id, image_url, attempts")
    .eq("model_version", cfg.modelVersion)
    .in("status", ["pending", "failed"])
    .lt("attempts", MAX_ATTEMPTS)
    .lte("next_attempt_at", new Date().toISOString())
    .order("next_attempt_at")
    .limit(limit);
  const rows = (data ?? []) as Row[];
  if (rows.length === 0) return { embedded: 0, reused: 0, failed: 0 };

  let failed = 0;
  const fail = async (r: Row, code: string) => {
    failed++;
    await sb
      .from("product_image_embeddings")
      .update({
        status: "failed",
        attempts: r.attempts + 1,
        last_error: code.slice(0, 200),
        next_attempt_at: new Date(Date.now() + backoffMinutes(r.attempts + 1) * 60_000).toISOString(),
        updated_at: new Date().toISOString()
      })
      .eq("id", r.id);
  };

  // Fetch bytes (a few at a time) and hash them.
  const fetched: Array<{ row: Row; bytes: Uint8Array; hash: string }> = [];
  for (let i = 0; i < rows.length; i += 6) {
    const part = rows.slice(i, i + 6);
    const got = await Promise.all(part.map(r => fetchImage(r.image_url)));
    for (let j = 0; j < part.length; j++) {
      const g = got[j];
      if (!g.ok) await fail(part[j], g.code);
      else fetched.push({ row: part[j], bytes: g.bytes, hash: createHash("sha256").update(g.bytes).digest("hex") });
    }
  }

  // Same bytes already embedded under this version: copy, don't recompute.
  let reused = 0;
  const hashes = [...new Set(fetched.map(f => f.hash))];
  const known = new Map<string, string>();
  for (let i = 0; i < hashes.length; i += 100) {
    const { data: hits } = await sb
      .from("product_image_embeddings")
      .select("image_hash, embedding")
      .eq("model_version", cfg.modelVersion)
      .eq("status", "indexed")
      .in("image_hash", hashes.slice(i, i + 100));
    for (const h of (hits ?? []) as Array<{ image_hash: string; embedding: string }>) known.set(h.image_hash, h.embedding);
  }
  const todo: typeof fetched = [];
  for (const f of fetched) {
    const emb = known.get(f.hash);
    if (!emb) {
      todo.push(f);
      continue;
    }
    const { error } = await sb
      .from("product_image_embeddings")
      .update({ status: "indexed", embedding: emb, image_hash: f.hash, last_error: null, indexed_at: new Date().toISOString() })
      .eq("id", f.row.id);
    if (error) await fail(f.row, "store_failed");
    else reused++;
  }

  let embedded = 0;
  for (let i = 0; i < todo.length; i += EMBED_BATCH) {
    const part = todo.slice(i, i + EMBED_BATCH);
    const res = await embedBatch(part.map(f => ({ id: String(f.row.id), bytes: f.bytes })));
    if (!res.ok) {
      for (const f of part) await fail(f.row, `service_${res.code}`);
      continue;
    }
    const byId = new Map(res.items.map(it => [it.id, it]));
    for (const f of part) {
      const it = byId.get(String(f.row.id));
      if (!it?.embedding) {
        await fail(f.row, it?.error?.code ?? "no_embedding");
        continue;
      }
      const { error } = await supabaseAdmin()
        .from("product_image_embeddings")
        .update({
          status: "indexed",
          embedding: `[${it.embedding.join(",")}]`,
          image_hash: f.hash,
          last_error: null,
          indexed_at: new Date().toISOString()
        })
        .eq("id", f.row.id);
      if (error) await fail(f.row, "store_failed");
      else embedded++;
    }
  }
  return { embedded, reused, failed };
}

/**
 * One bounded indexing run: register the model, drain the change queue, embed
 * what is pending — until `budgetMs` is used up. Safe to run concurrently with
 * itself only in the sense that rows are idempotent; schedule one at a time.
 */
export async function runIndexer(opts: { budgetMs: number }): Promise<IndexerStats | { error: string }> {
  const start = Date.now();
  const left = () => opts.budgetMs - (Date.now() - start);
  const reg = await registerModel();
  if (!reg.ok) return { error: reg.reason };

  const stats: IndexerStats = {
    version: cfg.modelVersion,
    queued_synced: 0,
    rows_added: 0,
    rows_removed: 0,
    embedded: 0,
    reused: 0,
    failed: 0,
    remaining_queue: 0,
    remaining_pending: 0,
    retrying: 0
  };
  while (left() > 5_000) {
    const q = await drainQueue(100);
    stats.queued_synced += q.synced;
    stats.rows_added += q.added;
    stats.rows_removed += q.removed;
    if (q.synced === 0) break;
  }
  while (left() > 15_000) {
    const p = await processPending(32);
    stats.embedded += p.embedded;
    stats.reused += p.reused;
    stats.failed += p.failed;
    if (p.embedded + p.reused + p.failed === 0) break;
  }

  const sb = supabaseAdmin();
  const [{ count: q }, { count: pend }, { count: retry }] = await Promise.all([
    sb.from("image_index_queue").select("product_id", { count: "exact", head: true }),
    sb.from("product_image_embeddings").select("id", { count: "exact", head: true }).eq("model_version", cfg.modelVersion).eq("status", "pending"),
    sb
      .from("product_image_embeddings")
      .select("id", { count: "exact", head: true })
      .eq("model_version", cfg.modelVersion)
      .eq("status", "failed")
      .lt("attempts", MAX_ATTEMPTS)
  ]);
  stats.remaining_queue = q ?? 0;
  stats.remaining_pending = pend ?? 0;
  stats.retrying = retry ?? 0;

  // First complete pass for a version (failures may still be retrying later),
  // and nothing active yet: switch it on.
  if (stats.remaining_queue === 0 && stats.remaining_pending === 0) {
    const { data: active } = await sb.from("image_index_models").select("version").eq("status", "active").maybeSingle();
    if (!active) {
      await sb.from("image_index_models").update({ status: "active", activated_at: new Date().toISOString() }).eq("version", cfg.modelVersion);
    }
  }
  return stats;
}

export type IndexStatus = {
  version: string;
  model: { status: string; dims: number | null; revision: string; activated_at: string | null } | null;
  counts: Record<string, { images: number; products: number }>;
  queue: number;
  gaveUp: number;
  recentFailures: Array<{ product_id: string; image_url: string; last_error: string | null; attempts: number; updated_at: string }>;
};

export async function indexStatus(): Promise<IndexStatus> {
  const sb = supabaseAdmin();
  const [{ data: model }, { data: counts }, { count: queue }, { count: gaveUp }, { data: failures }] = await Promise.all([
    sb.from("image_index_models").select("status, dims, revision, activated_at").eq("version", cfg.modelVersion).maybeSingle(),
    sb.rpc("image_index_status", { p_version: cfg.modelVersion }),
    sb.from("image_index_queue").select("product_id", { count: "exact", head: true }),
    sb
      .from("product_image_embeddings")
      .select("id", { count: "exact", head: true })
      .eq("model_version", cfg.modelVersion)
      .eq("status", "failed")
      .gte("attempts", MAX_ATTEMPTS),
    sb
      .from("product_image_embeddings")
      .select("product_id, image_url, last_error, attempts, updated_at")
      .eq("model_version", cfg.modelVersion)
      .eq("status", "failed")
      .order("updated_at", { ascending: false })
      .limit(20)
  ]);
  const c: IndexStatus["counts"] = {};
  for (const r of (counts ?? []) as Array<{ status: string; images: number; products: number }>) {
    c[r.status] = { images: Number(r.images), products: Number(r.products) };
  }
  return {
    version: cfg.modelVersion,
    model: (model as IndexStatus["model"]) ?? null,
    counts: c,
    queue: queue ?? 0,
    gaveUp: gaveUp ?? 0,
    recentFailures: (failures ?? []) as IndexStatus["recentFailures"]
  };
}

/** Admin: give every given-up row fresh attempts. */
export async function retryFailed(): Promise<number> {
  const { data, error } = await supabaseAdmin()
    .from("product_image_embeddings")
    .update({ attempts: 0, status: "pending", next_attempt_at: new Date().toISOString() })
    .eq("model_version", cfg.modelVersion)
    .eq("status", "failed")
    .select("id");
  if (error) throw error;
  return (data ?? []).length;
}
