import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import type { CatalogListItem, CatalogProduct } from "./types";

// Floor (not round) — matches features/products/queries.ts mapRow convention.
function discountPct(mrp: number, price: number): number | null {
  return mrp > price ? Math.floor(((mrp - price) / mrp) * 100) : null;
}

const CP_SELECT = `
  id, slug, name, description, condition, images, specs, processor,
  hsn_code, rating_avg, rating_count, review_count,
  brand:brands(slug), category:categories(slug)
`;

type CpRow = Omit<CatalogProduct, "brand_slug" | "category_slug"> & {
  brand: { slug: string } | null;
  category: { slug: string } | null;
};

function mapCp(r: CpRow): CatalogProduct {
  return {
    ...r,
    description: r.description ?? "",
    processor: r.processor ?? null,
    hsn_code: r.hsn_code ?? null,
    images: r.images ?? [],
    specs: r.specs ?? {},
    brand_slug: r.brand?.slug ?? "",
    category_slug: r.category?.slug ?? ""
  };
}

// Storefront list: catalog products that are approved + active AND have a live
// (lowest in-stock) offer, joined to that offer's price. Returns marketplace cards.
export async function listCatalogProductsForStorefront(): Promise<CatalogListItem[]> {
  const sb = await supabaseServer();
  const { data: eff, error: effErr } = await sb.rpc("catalog_effective_offers");
  if (effErr) throw effErr;
  const rows = (eff ?? []) as { catalog_product_id: string; price: number; mrp: number; seller_count: number }[];
  if (rows.length === 0) return [];
  const byId = new Map(rows.map(r => [r.catalog_product_id, r]));

  const { data, error } = await sb
    .from("catalog_products")
    .select(CP_SELECT)
    .eq("approval_status", "approved")
    .eq("active", true)
    .in("id", [...byId.keys()]);
  if (error) throw error;

  return ((data ?? []) as unknown as CpRow[]).map(row => {
    const cp = mapCp(row);
    const e = byId.get(cp.id)!;
    return { ...cp, price: e.price, mrp: e.mrp, discount_pct: discountPct(e.mrp, e.price), seller_count: e.seller_count };
  });
}

// Single catalog product by slug (storefront product page). Returns null if not
// approved/active or has no live offer. The page renders the effective price.
export async function getCatalogProductBySlug(slug: string): Promise<CatalogListItem | null> {
  const sb = await supabaseServer();
  // Gate on the catalog product's own status here: catalog_effective_offers()
  // only filters the offers table, so a rejected/inactive product with a live
  // offer would otherwise leak through as buyable.
  const { data, error } = await sb
    .from("catalog_products")
    .select(CP_SELECT)
    .eq("slug", slug)
    .eq("approval_status", "approved")
    .eq("active", true)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const cp = mapCp(data as unknown as CpRow);

  const { data: eff } = await sb.rpc("catalog_effective_offers");
  const e = ((eff ?? []) as { catalog_product_id: string; price: number; mrp: number; seller_count: number }[])
    .find(r => r.catalog_product_id === cp.id);
  if (!e) return null; // no live offer → not buyable → treat as 404 by caller
  return { ...cp, price: e.price, mrp: e.mrp, discount_pct: discountPct(e.mrp, e.price), seller_count: e.seller_count };
}
