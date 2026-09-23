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
