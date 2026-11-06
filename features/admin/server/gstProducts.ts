import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * Product tax control: which listings would be invoiced at a GST rate nobody
 * chose.
 *
 * A product does not carry a rate of its own. Since migration 103 each order
 * line is stamped from the product's HSN code — `gst_rate_for_hsn()`: the
 * code's admin-set rate, else its nearest rated parent, else the chapter's
 * typical rate (`gst_rate_reference`) — with a price slab taking over where
 * one is set on the HSN prefix, and 18% (`finance_settings.product_gst_pct`)
 * when none of those answers. So "a product whose rate does not match the HSN
 * master" cannot happen by construction; what can happen is a product with no
 * HSN, an HSN that is not a real code, or a real code nobody has rated. Those
 * are the three queues here.
 *
 * Read-only. Codes are corrected in the HSN manager (rates, and its "Fix these
 * listings" tool for codes not in the master); a missing code is set on the
 * product itself. Picking an HSN code is a GST classification and stays with a
 * human — the category hint below is offered, never applied.
 */

export type RateSource = "code" | "parent" | "chapter" | "slab" | "none";

export type ProductTaxRow = {
  id: string;
  name: string;
  hsn_code: string | null;
  category: string | null;
  seller: string | null;
  live: boolean;
  approval_status: string;
};

export type UnratedCode = {
  code: string;
  description: string | null;
  source: RateSource;
  rate_pct: number | null;
  products: number;
  live: number;
  examples: string[];
};

export type ProductTaxCheck = {
  counts: {
    products: number;
    live: number;
    missingHsn: number;
    missingHsnLive: number;
    notInMaster: number;
    bySource: Record<RateSource, number>;
  };
  missing: (ProductTaxRow & { hint_code: string | null; hint_count: number })[];
  notInMaster: ProductTaxRow[];
  /** Codes whose rate is not set on the code or a parent: chapter typical rate or the 18% fallback. */
  unrated: UnratedCode[];
  rated: UnratedCode[];
};

type ProductRaw = {
  id: string;
  name: string;
  hsn_code: string | null;
  category_id: string | null;
  seller_id: string | null;
  approval_status: string;
  visible: boolean;
};

const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

export async function getProductTaxCheck(): Promise<ProductTaxCheck> {
  const sb = supabaseAdmin();

  const products: ProductRaw[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await sb
      .from("products")
      .select("id, name, hsn_code, category_id, seller_id, approval_status, visible")
      .neq("approval_status", "rejected")
      .order("id")
      .range(page * 1000, page * 1000 + 999);
    if (error) throw error;
    products.push(...((data ?? []) as ProductRaw[]));
    if ((data ?? []).length < 1000) break;
  }

  const categoryIds = [...new Set(products.map(p => p.category_id).filter((c): c is string => !!c))];
  const sellerIds = [...new Set(products.map(p => p.seller_id).filter((c): c is string => !!c))];
  const codes = [...new Set(products.map(p => digits(p.hsn_code)).filter(c => c.length >= 2))];

  const [cats, sellers, master, slabs] = await Promise.all([
    categoryIds.length ? sb.from("categories").select("id, name").in("id", categoryIds) : Promise.resolve({ data: [], error: null }),
    sellerIds.length ? sb.from("sellers").select("user_id, business_name").in("user_id", sellerIds) : Promise.resolve({ data: [], error: null }),
    codes.length ? sb.from("hsn_codes").select("code, description").in("code", codes) : Promise.resolve({ data: [], error: null }),
    sb.from("gst_price_slabs").select("hsn_prefix")
  ]);
  if (cats.error) throw cats.error;
  if (sellers.error) throw sellers.error;
  if (master.error) throw master.error;

  const catName = new Map(((cats.data ?? []) as { id: string; name: string }[]).map(c => [c.id, c.name]));
  const sellerName = new Map(((sellers.data ?? []) as { user_id: string; business_name: string }[]).map(s => [s.user_id, s.business_name]));
  const inMaster = new Map(((master.data ?? []) as { code: string; description: string | null }[]).map(h => [h.code, h.description]));
  // Not fatal: without 103's table, no code is slab-priced.
  const slabPrefixes = slabs.error ? [] : ((slabs.data ?? []) as { hsn_prefix: string }[]).map(s => s.hsn_prefix);

  // The rate each code in use resolves to, by the same function checkout uses.
  const resolved = new Map<string, { source: RateSource; rate_pct: number | null }>();
  const validCodes = codes.filter(c => inMaster.has(c));
  for (let i = 0; i < validCodes.length; i += 8) {
    await Promise.all(
      validCodes.slice(i, i + 8).map(async code => {
        if (slabPrefixes.some(p => code.startsWith(p))) {
          resolved.set(code, { source: "slab", rate_pct: null });
          return;
        }
        const { data, error } = await sb.rpc("gst_rate_for_hsn", { p_code: code });
        if (error) throw error;
        const hit = ((data ?? []) as { rate_pct: number | string | null; source: string }[])[0];
        resolved.set(
          code,
          hit && hit.rate_pct !== null
            ? { source: (hit.source as RateSource) ?? "none", rate_pct: Number(hit.rate_pct) }
            : { source: "none", rate_pct: null }
        );
      })
    );
  }

  const toRow = (p: ProductRaw): ProductTaxRow => ({
    id: p.id,
    name: p.name,
    hsn_code: p.hsn_code,
    category: p.category_id ? catName.get(p.category_id) ?? null : null,
    seller: p.seller_id ? sellerName.get(p.seller_id) ?? null : null,
    live: p.approval_status === "approved" && p.visible,
    approval_status: p.approval_status
  });

  // The most-used valid code per category: a hint for a listing with none.
  const byCategory = new Map<string, Map<string, number>>();
  for (const p of products) {
    const code = digits(p.hsn_code);
    if (!p.category_id || !inMaster.has(code)) continue;
    const m = byCategory.get(p.category_id) ?? new Map<string, number>();
    m.set(code, (m.get(code) ?? 0) + 1);
    byCategory.set(p.category_id, m);
  }
  const hintFor = (categoryId: string | null) => {
    const m = categoryId ? byCategory.get(categoryId) : undefined;
    if (!m) return { hint_code: null, hint_count: 0 };
    const [code, count] = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    return { hint_code: code, hint_count: count };
  };

  const missing: ProductTaxCheck["missing"] = [];
  const notInMaster: ProductTaxRow[] = [];
  const byCode = new Map<string, UnratedCode>();
  const bySource: Record<RateSource, number> = { code: 0, parent: 0, chapter: 0, slab: 0, none: 0 };

  for (const p of products) {
    const row = toRow(p);
    const code = digits(p.hsn_code);
    if (!code) {
      missing.push({ ...row, ...hintFor(p.category_id) });
      continue;
    }
    if (!inMaster.has(code)) {
      notInMaster.push(row);
      continue;
    }
    const r = resolved.get(code) ?? { source: "none" as RateSource, rate_pct: null };
    if (row.live) bySource[r.source] += 1;
    const entry = byCode.get(code) ?? {
      code,
      description: inMaster.get(code) ?? null,
      source: r.source,
      rate_pct: r.rate_pct,
      products: 0,
      live: 0,
      examples: []
    };
    entry.products += 1;
    if (row.live) entry.live += 1;
    if (entry.examples.length < 3) entry.examples.push(p.name);
    byCode.set(code, entry);
  }

  const all = [...byCode.values()].sort((a, b) => b.live - a.live || b.products - a.products);
  const liveSort = (a: ProductTaxRow, b: ProductTaxRow) => Number(b.live) - Number(a.live) || a.name.localeCompare(b.name);

  return {
    counts: {
      products: products.length,
      live: products.filter(p => p.approval_status === "approved" && p.visible).length,
      missingHsn: missing.length,
      missingHsnLive: missing.filter(m => m.live).length,
      notInMaster: notInMaster.length,
      bySource
    },
    missing: missing.sort(liveSort),
    notInMaster: notInMaster.sort(liveSort),
    unrated: all.filter(c => c.source === "chapter" || c.source === "none"),
    rated: all.filter(c => c.source === "code" || c.source === "parent" || c.source === "slab")
  };
}
