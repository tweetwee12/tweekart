import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getProductsByIds } from "@/features/products/queries";
import { feedPage, FEED_PAGE_SIZE } from "@/features/recommendations/server";
import { isValidPincode } from "@/lib/pincode";
import type { Product } from "@/lib/types";
import { imageSearchConfig as cfg } from "./config";
import { embedQuery } from "./client";

/**
 * Search by photo: embed the customer's (already cropped) photo, find the
 * nearest catalogue images, group them by product, keep only live in-stock
 * products that pass the filters, and return a fixed ranked id list plus its
 * first page. Further pages come from POST /api/feed/products with the same
 * ids (which also re-applies stock and the PIN-code check), so paging is
 * stable and never repeats a product.
 *
 * Similarity is a ranking signal only: it is never shown as a percentage, and
 * there is no cutoff unless IMAGE_SEARCH_MIN_SIMILARITY was calibrated.
 */

export type PhotoFilters = { category?: string | null; priceMin?: number | null; priceMax?: number | null };

export type PhotoSearchResult =
  | {
      ok: true;
      ids: string[];
      items: Product[];
      consumed: number;
      /** product id → the variant whose image matched (for ?variant=). */
      variants: Record<string, string>;
      /** Categories among all matches (before the category filter), for the filter UI. */
      categories: Array<{ slug: string; name: string; count: number }>;
      pincode: string | null;
      unserviceable: boolean;
    }
  | { ok: false; reason: "disabled" | "index_not_ready" | "service_unavailable" | "bad_image" | "too_large" | "busy"; detail?: string };

const CANDIDATE_STEPS = [300, 1200];

type Match = { product_id: string; variant_id: string | null; image_url: string; similarity: number };

export async function searchByPhoto(input: {
  bytes: Uint8Array;
  contentType: string;
  filters: PhotoFilters;
  pincode: string | null;
}): Promise<PhotoSearchResult> {
  const sb = supabaseAdmin();
  const { data: model } = await sb.from("image_index_models").select("status").eq("version", cfg.modelVersion).maybeSingle();
  if ((model as { status: string } | null)?.status !== "active") return { ok: false, reason: "index_not_ready" };

  const q = await embedQuery(input.bytes, input.contentType);
  if (!q.ok) {
    if (["unsupported_type", "malformed_image", "empty"].includes(q.code)) return { ok: false, reason: "bad_image" };
    if (["payload_too_large", "too_many_pixels"].includes(q.code)) return { ok: false, reason: "too_large" };
    if (q.code === "busy") return { ok: false, reason: "busy" };
    return { ok: false, reason: "service_unavailable", detail: q.code };
  }
  if (q.version !== cfg.modelVersion) return { ok: false, reason: "service_unavailable", detail: "version_mismatch" };

  const f = input.filters;
  const passes = (p: Product) =>
    (!f.category || p.category_slug === f.category) &&
    (f.priceMin == null || p.price >= f.priceMin) &&
    (f.priceMax == null || p.price <= f.priceMax);

  let grouped: Match[] = [];
  let cards: Product[] = [];
  for (const k of CANDIDATE_STEPS) {
    const { data, error } = await sb.rpc("match_product_images", { p_version: cfg.modelVersion, p_query: q.embedding, p_limit: k });
    if (error) return { ok: false, reason: "service_unavailable", detail: "match_failed" };
    const rows = ((data ?? []) as Match[]).map(r => ({ ...r, similarity: Number(r.similarity) }));
    // Best image per product (rows arrive best first).
    const seen = new Set<string>();
    grouped = [];
    for (const r of rows) {
      if (seen.has(r.product_id)) continue;
      if (cfg.minSimilarity != null && r.similarity < cfg.minSimilarity) continue;
      seen.add(r.product_id);
      grouped.push(r);
    }
    cards = await cardsFor(grouped.map(g => g.product_id));
    const enough = cards.filter(passes).length >= FEED_PAGE_SIZE;
    const exhausted = rows.length < k;
    if (enough || exhausted) break;
  }

  const categories = new Map<string, { slug: string; name: string; count: number }>();
  for (const c of cards) {
    if (!c.category_slug) continue;
    const e = categories.get(c.category_slug) ?? { slug: c.category_slug, name: c.category, count: 0 };
    e.count++;
    categories.set(c.category_slug, e);
  }

  const filtered = cards.filter(passes);
  const ids = filtered.map(c => c.id);
  const variants: Record<string, string> = {};
  for (const g of grouped) if (g.variant_id) variants[g.product_id] = g.variant_id;

  const pin = input.pincode && isValidPincode(input.pincode) ? input.pincode : null;
  let items: Product[];
  let consumed: number;
  let unserviceable = false;
  if (pin) {
    const page = await feedPage(ids, pin);
    items = page.items;
    consumed = page.consumed;
    unserviceable = page.unserviceable;
  } else {
    items = filtered.slice(0, FEED_PAGE_SIZE);
    consumed = items.length;
  }

  return {
    ok: true,
    ids,
    items,
    consumed,
    variants,
    categories: [...categories.values()].sort((a, b) => b.count - a.count),
    pincode: pin,
    unserviceable
  };
}

/** Live, in-stock cards for these ids, in the same order (150 per query). */
async function cardsFor(ids: string[]): Promise<Product[]> {
  const out: Product[] = [];
  for (let i = 0; i < ids.length; i += 150) out.push(...(await getProductsByIds(ids.slice(i, i + 150))));
  return out;
}
