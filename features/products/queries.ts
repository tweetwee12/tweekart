import "server-only";
import { unstable_cache } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
import { supabasePublic } from "@/lib/supabase/public";
import type { ListingFilters, Product } from "@/lib/types";

export const PAGE_SIZE = 24;

const SELECT = `
  id, slug, name, condition, price, mrp, stock, images, specs, processor,
  rating_avg, rating_count, review_count,
  cod_available, free_delivery, delivery_eta_days,
  approval_status, visible, b2c_available,
  brand:brands(slug, name),
  category:categories(slug, name)
`;

type Row = Omit<Product, "brand" | "brand_slug" | "category" | "category_slug" | "discount_pct"> & {
  b2c_available: boolean;
  brand: { slug: string; name: string } | null;
  category: { slug: string; name: string } | null;
};

function mapRow(r: Row): Product {
  // Floor, not round — matches the Flipkart/Meesho convention the design system
  // is modelled on (a 16.7% saving shows as −16%, never −17%).
  const discount_pct = r.mrp > r.price ? Math.floor(((r.mrp - r.price) / r.mrp) * 100) : null;
  return {
    ...r,
    brand: r.brand?.name ?? "",
    brand_slug: r.brand?.slug ?? "",
    category: r.category?.name ?? "",
    category_slug: r.category?.slug ?? "",
    discount_pct
  };
}

// Base storefront filter — visibility rules + the B2C channel gate so that
// B2B-only listings never leak onto the customer storefront.
function applyStorefrontVisibility<T>(q: T): T {
  // @ts-expect-error chained query builder
  return q.eq("approval_status", "approved").eq("visible", true).gt("stock", 0).eq("b2c_available", true);
}

export type FilterFacets = {
  categories: { slug: string; name: string }[];
  brands: { slug: string; name: string }[];
};

// Category + brand options for the listing-page filter rail. These change
// rarely and are the same for everyone, so they're cached across requests
// (revalidate 5 min) via the cookieless anon client.
export const getFilterFacets = unstable_cache(
  async (): Promise<FilterFacets> => {
    const sb = supabasePublic();
    const [cats, brands] = await Promise.all([
      sb.from("categories").select("slug, name").order("name"),
      sb.from("brands").select("slug, name").order("name")
    ]);
    return {
      categories: (cats.data ?? []) as { slug: string; name: string }[],
      brands: (brands.data ?? []) as { slug: string; name: string }[]
    };
  },
  ["product-filter-facets"],
  { revalidate: 300, tags: ["catalog:facets"] }
);

export type BrowseTile = { slug: string; name: string; image: string | null; brand: string };
export type CategoryBrowse = {
  // Only categories that actually have storefront products, in display order.
  categories: { slug: string; name: string }[];
  // category slug -> its products (already grouped-friendly, ordered by brand then name).
  byCategory: Record<string, BrowseTile[]>;
};

// Data for the two-pane mobile category browser: every storefront category on
// the left, its products (as image tiles) on the right. Cookieless + cached so
// the /categories page stays static / ISR.
export const getCategoryBrowse = unstable_cache(
  async (): Promise<CategoryBrowse> => {
    const sb = supabasePublic();
    const { data } = await applyStorefrontVisibility(
      sb.from("products").select(`
        slug, name, images,
        brand:brands(name),
        category:categories(slug, name)
      `)
    ).order("name");

    type PRow = {
      slug: string;
      name: string;
      images: string[] | null;
      brand: { name: string } | null;
      category: { slug: string; name: string } | null;
    };
    const rows = (data ?? []) as unknown as PRow[];

    const nameBySlug = new Map<string, string>();
    const byCategory: Record<string, BrowseTile[]> = {};
    for (const r of rows) {
      const cslug = r.category?.slug;
      if (!cslug) continue;
      if (!nameBySlug.has(cslug)) nameBySlug.set(cslug, r.category?.name ?? cslug);
      (byCategory[cslug] ??= []).push({
        slug: r.slug,
        name: r.name,
        image: r.images?.[0] ?? null,
        brand: r.brand?.name ?? ""
      });
    }
    // Sort each category's tiles by brand then name so the right pane groups cleanly.
    for (const slug of Object.keys(byCategory)) {
      byCategory[slug].sort((a, b) => a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name));
    }
    const categories = Array.from(nameBySlug.entries())
      .map(([slug, name]) => ({ slug, name }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return { categories, byCategory };
  },
  ["category-browse"],
  { revalidate: 300, tags: ["catalog:facets"] }
);

export async function listProducts(filters: ListingFilters): Promise<{ items: Product[]; total: number }> {
  // Cookieless anon client: this only reads public catalog tables (RLS is off) and
  // never needs the session. Using supabaseServer() here would read cookies and
  // force every caller dynamic — notably the homepage's CategoryProductRow, which
  // must stay static/ISR. (Search/listing pages stay dynamic via their searchParams.)
  const sb = supabasePublic();

  // Resolve slug filters to FK ids. Filtering products.category_id / brand_id is
  // correct; filtering an embedded join column (`category.slug`) only nulls the
  // embed, it doesn't drop the parent row.
  let categoryId: string | null = null;
  if (filters.category) {
    const { data } = await sb.from("categories").select("id").eq("slug", filters.category).maybeSingle();
    categoryId = (data as { id: string } | null)?.id ?? null;
    if (!categoryId) return { items: [], total: 0 }; // unknown category slug
  }
  let brandIds: string[] | null = null;
  if (filters.brand?.length) {
    const { data } = await sb.from("brands").select("id").in("slug", filters.brand);
    brandIds = ((data ?? []) as { id: string }[]).map(b => b.id);
    if (brandIds.length === 0) return { items: [], total: 0 }; // no matching brands
  }

  let q = sb.from("products").select(SELECT, { count: "exact" });
  q = applyStorefrontVisibility(q);

  // Keyword search. Split the query into words and require every word (AND) to
  // appear in at least one searchable field — product name, description,
  // processor, brand name, or category name (OR within a word). This makes
  // multi-word and brand/category searches work, not just a single contiguous
  // substring of the name (e.g. "frontech keyboard" or "samsung").
  const qLower = filters.q?.toLowerCase().trim() ?? "";
  const tokens = qLower
    .split(/\s+/)
    // Strip characters that have meaning in PostgREST's `or` grammar / LIKE.
    .map(t => t.replace(/[(),%*"]/g, "").trim())
    .filter(Boolean)
    .slice(0, 6);

  if (tokens.length) {
    // Brands/categories are FK joins, so resolve names → ids once (in memory)
    // rather than per token, then match ids inside each word's OR group.
    const [{ data: allBrands }, { data: allCats }] = await Promise.all([
      sb.from("brands").select("id, name"),
      sb.from("categories").select("id, name")
    ]);
    const brandList = (allBrands ?? []) as { id: string; name: string }[];
    const catList = (allCats ?? []) as { id: string; name: string }[];

    for (const tok of tokens) {
      const conds = [`name.ilike.%${tok}%`, `description.ilike.%${tok}%`, `processor.ilike.%${tok}%`];
      const bIds = brandList.filter(b => b.name.toLowerCase().includes(tok)).map(b => b.id);
      if (bIds.length) conds.push(`brand_id.in.(${bIds.join(",")})`);
      const cIds = catList.filter(c => c.name.toLowerCase().includes(tok)).map(c => c.id);
      if (cIds.length) conds.push(`category_id.in.(${cIds.join(",")})`);
      q = q.or(conds.join(","));
    }
  }
  if (categoryId) q = q.eq("category_id", categoryId);
  if (brandIds) q = q.in("brand_id", brandIds);
  if (filters.processor?.length) q = q.in("processor", filters.processor);
  if (filters.condition?.length) q = q.in("condition", filters.condition);
  if (filters.priceMin != null) q = q.gte("price", filters.priceMin);
  if (filters.priceMax != null) q = q.lte("price", filters.priceMax);

  const page = Math.max(1, filters.page ?? 1);
  const from = (page - 1) * PAGE_SIZE;

  // Relevance ranking for the default sort on a keyword search: a DB query can't
  // order by "how well does this match", so fetch the top-rated matches and
  // re-rank them in memory (name hits beat brand/category-only hits). Other
  // explicit sorts (price, new, …) and non-search listings stay DB-ordered.
  if (tokens.length && (filters.sort ?? "relevance") === "relevance") {
    const { data, count, error } = await q.order("rating_avg", { ascending: false }).limit(SEARCH_RANK_CAP);
    if (error) throw error;
    const scored = ((data ?? []) as unknown as Row[])
      .map(mapRow)
      .sort((a, b) => relevance(b, qLower, tokens) - relevance(a, qLower, tokens) || b.rating_avg - a.rating_avg || b.review_count - a.review_count);
    return { items: scored.slice(from, from + PAGE_SIZE), total: count ?? scored.length };
  }

  switch (filters.sort) {
    case "price-asc":
      q = q.order("price", { ascending: true });
      break;
    case "price-desc":
      q = q.order("price", { ascending: false });
      break;
    case "new":
      q = q.order("created_at", { ascending: false });
      break;
    case "discount":
      // Postgres has no virtual column for discount, approximate with mrp-price desc.
      q = q.order("mrp", { ascending: false });
      break;
    default:
      q = q.order("rating_avg", { ascending: false });
  }

  q = q.range(from, from + PAGE_SIZE - 1);

  const { data, count, error } = await q;
  if (error) throw error;
  return { items: ((data ?? []) as unknown as Row[]).map(mapRow), total: count ?? 0 };
}

// How many top-rated matches to pull for in-memory relevance re-ranking. ~10
// pages of results; broad searches rarely need to page deeper than this.
const SEARCH_RANK_CAP = 240;

// Relevance score for a search hit. Name matches rank above brand/category-only
// matches; an exact / prefix / full-substring name hit ranks highest.
function relevance(p: Product, qLower: string, tokens: string[]): number {
  const name = p.name.toLowerCase();
  const brand = (p.brand ?? "").toLowerCase();
  const category = (p.category ?? "").toLowerCase();
  let s = 0;
  if (name === qLower) s += 1000;
  else if (name.startsWith(qLower)) s += 500;
  else if (qLower.includes(" ") && name.includes(qLower)) s += 250;
  s += tokens.filter(t => name.includes(t)).length * 80;
  if (tokens.some(t => brand.includes(t))) s += 50;
  if (tokens.some(t => category.includes(t))) s += 25;
  return s;
}

// Used by CMS product rows. Tag-based for "refurbished picks" / "new arrivals" / "flash sale".
// Cached across requests (revalidate 60s) via the cookieless anon client — the
// homepage renders several of these rows, so this keeps it off N per-request DB
// round-trips. Args (tag, limit) are folded into the cache key automatically.
export const listProductsByTag = unstable_cache(
  async (tag: "refurbished" | "new-arrivals" | "flash-sale", limit = 8): Promise<Product[]> => {
    const sb = supabasePublic();
    let q = sb.from("products").select(SELECT).limit(limit);
    q = applyStorefrontVisibility(q);

    if (tag === "refurbished") q = q.eq("condition", "refurbished").order("rating_avg", { ascending: false });
    if (tag === "new-arrivals") q = q.order("created_at", { ascending: false });
    if (tag === "flash-sale") q = q.order("mrp", { ascending: false }); // largest abs savings first

    const { data, error } = await q;
    if (error) throw error;
    return ((data ?? []) as unknown as Row[]).map(mapRow);
  },
  ["products-by-tag"],
  { revalidate: 60, tags: ["catalog:products"] }
);

// All indexable storefront product slugs, for the sitemap. Cached + cookieless;
// only live (approved/visible/in-stock/B2C) products, matching what's crawlable.
export const listAllProductSlugs = unstable_cache(
  async (): Promise<{ slug: string; updatedAt: string }[]> => {
    const sb = supabasePublic();
    let q = sb.from("products").select("slug, created_at");
    q = applyStorefrontVisibility(q);
    const { data, error } = await q;
    if (error) throw error;
    return ((data ?? []) as { slug: string; created_at: string }[]).map(r => ({
      slug: r.slug,
      updatedAt: r.created_at
    }));
  },
  ["all-product-slugs"],
  { revalidate: 300, tags: ["catalog:products"] }
);

export async function getProductBySlug(slug: string): Promise<Product | null> {
  const sb = await supabaseServer();
  // Detail view also pulls `description` (omitted from the lean listing SELECT)
  // for the page body and Product structured data.
  const { data, error } = await sb.from("products").select(`${SELECT}, description`).eq("slug", slug).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as unknown as Row & { description: string | null };
  // Per spec: not approved + visible → 404. Out of stock is rendered, not 404.
  // B2B-only listings (b2c_available=false) are also 404 on the customer surface.
  if (row.approval_status !== "approved" || !row.visible || !row.b2c_available) return null;
  return { ...mapRow(row), description: row.description };
}
