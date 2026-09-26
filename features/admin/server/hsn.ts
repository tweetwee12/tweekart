import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import type { HsnSearchRow, HsnStats } from "@/features/hsn/types";

// The HSN/SAC master (migration 076). Search and rate resolution live in
// Postgres so the picker, the manager and the product forms all rank and
// resolve identically — see the migration for why keywords exist and why rates
// are never derived.

export async function searchHsnCodes(opts: {
  q?: string;
  kind?: "hsn" | "sac" | null;
  limit?: number;
  onlyUnrated?: boolean;
}): Promise<HsnSearchRow[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("search_hsn_codes", {
    p_q: opts.q ?? "",
    p_kind: opts.kind ?? null,
    p_limit: opts.limit ?? 20,
    p_only_unrated: opts.onlyUnrated ?? false
  });
  if (error) throw error;
  return ((data ?? []) as HsnSearchRow[]).map(r => ({
    ...r,
    gst_rate_pct: r.gst_rate_pct == null ? null : Number(r.gst_rate_pct),
    effective_rate_pct: r.effective_rate_pct == null ? null : Number(r.effective_rate_pct)
  }));
}

export async function getHsnCode(code: string): Promise<HsnSearchRow | null> {
  const rows = await searchHsnCodes({ q: code, limit: 5 });
  return rows.find(r => r.code === code.trim()) ?? null;
}

/**
 * Set (or clear) the GST rate on one code.
 *
 * A rate is cleared with `null`, not 0 — 0% is a real GST rate (most
 * unprocessed food is nil-rated), so the two must stay distinguishable.
 */
export async function setHsnRate(
  adminUserId: string,
  code: string,
  input: { gst_rate_pct: number | null; rate_note: string | null; keywords?: string | null }
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const trimmed = code.trim();
  if (!/^\d{2,8}$/.test(trimmed)) return { ok: false, reason: "HSN code must be 2–8 digits" };

  const rate = input.gst_rate_pct;
  if (rate != null && (!Number.isFinite(rate) || rate < 0 || rate > 100)) {
    return { ok: false, reason: "Rate must be between 0 and 100" };
  }
  const note = input.rate_note?.trim() || null;
  if (note && note.length > 200) return { ok: false, reason: "Note must be 200 characters or fewer" };
  const keywords = input.keywords?.trim().toLowerCase().replace(/\s+/g, " ") || null;
  if (keywords && keywords.length > 400) return { ok: false, reason: "Keywords must be 400 characters or fewer" };

  const sb = await supabaseServer();
  const patch: Record<string, unknown> = {
    gst_rate_pct: rate,
    rate_note: note,
    rate_updated_at: new Date().toISOString(),
    rate_updated_by: adminUserId
  };
  if (input.keywords !== undefined) patch.keywords = keywords;

  const { data, error } = await sb.from("hsn_codes").update(patch).eq("code", trimmed).select("code").maybeSingle();
  if (error) return { ok: false, reason: error.message };
  if (!data) return { ok: false, reason: "That code is not in the HSN master" };
  return { ok: true };
}

/**
 * Coverage, for the manager's header.
 *
 * `unknown_codes` is the number a picker can't explain: codes listings use that
 * are not in the master at all. They exist because the product form only ever
 * checked that the HSN was 4–8 digits, so "12345678" passed.
 */
export async function getHsnStats(): Promise<HsnStats> {
  const sb = await supabaseServer();
  const [{ count: total }, { count: rated }, { count: inUse }, unknown, listings] = await Promise.all([
    sb.from("hsn_codes").select("code", { count: "exact", head: true }),
    sb.from("hsn_codes").select("code", { count: "exact", head: true }).not("gst_rate_pct", "is", null),
    sb.from("hsn_codes").select("code", { count: "exact", head: true }).gt("usage_count", 0),
    sb.rpc("hsn_codes_not_in_master"),
    sb.from("products").select("hsn_code", { count: "exact", head: true }).not("hsn_code", "is", null)
  ]);

  const unknownRows = (unknown.data ?? []) as { code: string; listings: number }[];
  return {
    total: total ?? 0,
    rated: rated ?? 0,
    in_use: inUse ?? 0,
    listings_with_hsn: listings.count ?? 0,
    unknown_codes: unknownRows.map(r => ({ ...r, listings: Number(r.listings) }))
  };
}

export async function refreshHsnUsage(): Promise<number> {
  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("refresh_hsn_usage");
  if (error) throw error;
  return Number(data ?? 0);
}

/**
 * Every listing whose HSN code is not in the master, with whatever evidence
 * exists for a replacement.
 *
 * Two kinds of evidence, and they are NOT equally good:
 *
 *  - `ancestor` — the typed code with its trailing digits removed until it
 *    matches a real 6-digit SUBHEADING (62089100 → 620891 "OF COTTON", which
 *    is that nightdress exactly). That keeps the seller's own classification
 *    and merely makes it valid, so it is safe to preselect. Stopping at 4
 *    digits was not: it prefilled 8445 "MACHINES FOR PREPARING TEXTILE FIBRES"
 *    for a test listing called "demoo", on the strength of shared leading
 *    digits alone.
 *
 *  - `category` — the code most used by other listings in the same category.
 *    Good for a coherent category (live plants all sit on 06029090) and
 *    actively wrong for a grab-bag one: in this catalogue it would file a
 *    portable fan under "LASER JET PRINTER" and a lithium battery under
 *    "WASTE AND SCRAP OF PRECIOUS METAL". Offered as a hint, never preselected.
 *
 * Anything with neither is left for a human. Classifying goods for GST is not
 * something this code can do on the seller's behalf.
 */
export type InvalidHsnListing = {
  product_id: string;
  product_name: string;
  bad_code: string;
  category_name: string | null;
  seller_name: string | null;
  approval_status: string;
  visible: boolean;
  suggestion: string | null;
  suggestion_description: string | null;
  suggestion_kind: "ancestor" | null;
  hint_code: string | null;
  hint_description: string | null;
  hint_listings: number | null;
};

export async function listInvalidHsnListings(): Promise<InvalidHsnListing[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("invalid_hsn_listings");
  if (error) throw error;
  return ((data ?? []) as InvalidHsnListing[]).map(r => ({
    ...r,
    hint_listings: r.hint_listings == null ? null : Number(r.hint_listings)
  }));
}

/**
 * Point one listing at a different HSN code.
 *
 * Narrow on purpose — it writes `hsn_code` and nothing else, so fixing a code
 * cannot send a live listing back through review the way a full admin product
 * edit would. The code must exist in the master: the whole point is to stop
 * free-typed numbers getting in.
 */
export async function setListingHsn(
  adminUserId: string,
  productId: string,
  code: string
): Promise<{ ok: true; product_name: string } | { ok: false; reason: string }> {
  const trimmed = code.trim();
  if (!/^\d{2,8}$/.test(trimmed)) return { ok: false, reason: "HSN code must be 2–8 digits" };

  const sb = await supabaseServer();
  const { data: known } = await sb.from("hsn_codes").select("code").eq("code", trimmed).maybeSingle();
  if (!known) return { ok: false, reason: "That code is not in the HSN master" };

  const { data, error } = await sb
    .from("products")
    .update({ hsn_code: trimmed })
    .eq("id", productId)
    .select("name")
    .maybeSingle();
  if (error) return { ok: false, reason: error.message };
  if (!data) return { ok: false, reason: "No such listing" };

  void adminUserId;
  return { ok: true, product_name: (data as { name: string }).name };
}

// ---------------------------------------------------------------------------
// Browsing the whole master, and editing rates in bulk
// ---------------------------------------------------------------------------

export type HsnRateFilter = "all" | "rated" | "unrated" | "in_use";

export type HsnPage = {
  rows: HsnSearchRow[];
  total: number;
  page: number;
  pageSize: number;
};

/**
 * A page of the master, ordered by code.
 *
 * The search RPC ranks by relevance and caps at a handful of rows, which is
 * right for a picker and wrong for a grid: an editor needs a stable order it
 * can page through and come back to. So browsing reads the table directly and
 * only borrows the RPC's full-text index when there is a query.
 */
export async function listHsnPage(opts: {
  q?: string;
  kind?: "hsn" | "sac" | null;
  rate?: HsnRateFilter;
  chapter?: string | null;
  page?: number;
  pageSize?: number;
}): Promise<HsnPage> {
  const page = Math.max(1, Math.trunc(opts.page ?? 1));
  const pageSize = Math.min(200, Math.max(10, Math.trunc(opts.pageSize ?? 50)));
  const sb = await supabaseServer();

  let query = sb
    .from("hsn_codes")
    .select("code, kind, description, keywords, digits, usage_count, gst_rate_pct, rate_note", { count: "exact" });

  if (opts.kind) query = query.eq("kind", opts.kind);
  if (opts.chapter) query = query.eq("chapter", opts.chapter);
  if (opts.rate === "rated") query = query.not("gst_rate_pct", "is", null);
  if (opts.rate === "unrated") query = query.is("gst_rate_pct", null);
  if (opts.rate === "in_use") query = query.gt("usage_count", 0);

  const q = (opts.q ?? "").trim();
  if (q) {
    // A digit string is a code prefix — "8471" should list the whole heading,
    // which full-text search would not do. Anything else goes to the index.
    if (/^\d+$/.test(q)) query = query.like("code", `${q}%`);
    else query = query.textSearch("search", q, { type: "websearch" });
  }

  const from = (page - 1) * pageSize;
  const { data, error, count } = await query.order("code").range(from, from + pageSize - 1);
  if (error) throw error;

  const rows = (data ?? []) as Array<{
    code: string;
    kind: "hsn" | "sac";
    description: string;
    keywords: string | null;
    digits: number;
    usage_count: number;
    gst_rate_pct: string | number | null;
    rate_note: string | null;
  }>;

  return {
    rows: await withEffectiveRates(rows),
    total: count ?? 0,
    page,
    pageSize
  };
}

/**
 * Fill in each row's effective rate the same way gst_rate_for_hsn() does:
 * the longest prefix of the code that carries a rate wins, and failing that
 * the chapter default. Recomputed here rather than called per row, which would
 * be one query each; getting it wrong would show a rate in the grid that the
 * product form disagrees with.
 */
async function withEffectiveRates(
  rows: Array<{
    code: string;
    kind: "hsn" | "sac";
    description: string;
    keywords: string | null;
    digits: number;
    usage_count: number;
    gst_rate_pct: string | number | null;
    rate_note: string | null;
  }>
): Promise<HsnSearchRow[]> {
  if (rows.length === 0) return [];
  const sb = await supabaseServer();

  // Every prefix that could carry a rate, and every parent heading whose
  // description we show when a row's own is just "OTHER".
  const prefixes = new Set<string>();
  for (const r of rows) {
    for (let n = 2; n <= r.code.length; n++) prefixes.add(r.code.slice(0, n));
  }
  const chapters = [...new Set(rows.map(r => r.code.slice(0, 2)))];

  const [{ data: ancestors }, { data: chapterRates }] = await Promise.all([
    sb.from("hsn_codes").select("code, description, gst_rate_pct, rate_note").in("code", [...prefixes]),
    sb.from("gst_rate_reference").select("hsn_chapter, rate_pct").in("hsn_chapter", chapters)
  ]);

  const byCode = new Map(
    ((ancestors ?? []) as Array<{ code: string; description: string; gst_rate_pct: string | number | null; rate_note: string | null }>).map(
      a => [a.code, a]
    )
  );
  const byChapter = new Map(
    ((chapterRates ?? []) as Array<{ hsn_chapter: string; rate_pct: string | number }>).map(c => [
      c.hsn_chapter,
      Number(c.rate_pct)
    ])
  );

  return rows.map(r => {
    const own = r.gst_rate_pct == null ? null : Number(r.gst_rate_pct);

    let effective: number | null = null;
    let source: HsnSearchRow["rate_source"] = null;
    // Longest prefix first, so a rate on the code itself beats its heading.
    for (let n = r.code.length; n >= 2; n--) {
      const hit = byCode.get(r.code.slice(0, n));
      if (hit?.gst_rate_pct != null) {
        effective = Number(hit.gst_rate_pct);
        source = hit.code === r.code ? "code" : "parent";
        break;
      }
    }
    if (effective == null) {
      const ch = byChapter.get(r.code.slice(0, 2));
      if (ch != null) {
        effective = ch;
        source = "chapter";
      }
    }

    // The CBIC master describes most 8-digit leaves as just "OTHER"; the
    // meaning is one level up, so carry the nearest parent that says more.
    let parent: string | null = null;
    for (let n = r.code.length - 2; n >= 2; n -= 2) {
      const up = byCode.get(r.code.slice(0, n));
      if (up && up.description && !/^other$/i.test(up.description.trim())) {
        parent = up.description;
        break;
      }
    }

    return {
      code: r.code,
      kind: r.kind,
      description: r.description,
      parent_description: parent,
      keywords: r.keywords,
      digits: r.digits,
      usage_count: r.usage_count,
      gst_rate_pct: own,
      rate_note: r.rate_note,
      effective_rate_pct: effective,
      rate_source: source
    } satisfies HsnSearchRow;
  });
}

export type HsnRateEdit = {
  code: string;
  gst_rate_pct: number | null;
  rate_note?: string | null;
  keywords?: string | null;
};

/**
 * Apply many rate edits at once — what a grid produces when somebody fills a
 * column in and saves.
 *
 * Updates run in small parallel batches rather than one statement: `code` is
 * the primary key and each row gets a different value, and an upsert would
 * have to supply `kind` and `description` too, which are NOT NULL and none of
 * the grid's business. Every edit is validated by setHsnRate, so a bad row is
 * reported by code and the rest still land.
 */
export async function setHsnRatesBulk(
  adminUserId: string,
  edits: HsnRateEdit[]
): Promise<{ ok: true; saved: number; failed: Array<{ code: string; reason: string }> }> {
  const failed: Array<{ code: string; reason: string }> = [];
  let saved = 0;

  for (let i = 0; i < edits.length; i += 20) {
    const batch = edits.slice(i, i + 20);
    const results = await Promise.all(
      batch.map(async e => {
        const res = await setHsnRate(adminUserId, e.code, {
          gst_rate_pct: e.gst_rate_pct,
          rate_note: e.rate_note ?? null,
          ...(e.keywords !== undefined ? { keywords: e.keywords } : {})
        });
        return { code: e.code, res };
      })
    );
    for (const { code, res } of results) {
      if (res.ok) saved++;
      else failed.push({ code, reason: res.reason });
    }
  }
  return { ok: true, saved, failed };
}
