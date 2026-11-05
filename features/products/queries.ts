import "server-only";
import { unstable_cache } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
import { supabasePublic } from "@/lib/supabase/public";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { ListingFilters, Product, ProductSeller, ProductVariant, VariantGroupSibling } from "@/lib/types";
import { MAX_VARIANT_GROUP_SIZE } from "@/lib/variant-group";
import type { SizeChart } from "@/lib/size-chart";
import type { ReturnPolicy } from "@/lib/return-policy";
import { getSellerSupplyScopes } from "@/features/seller/supply-scope";

export const PAGE_SIZE = 24;

// Upper bound on a caller-supplied `pageSize`. Anyone can hit /api/products,
// so the page size is clamped rather than trusted; 50 is what the homepage
// all-products feed loads per scroll (ALL_PRODUCTS_PAGE_SIZE).
export const MAX_PAGE_SIZE = 50;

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

  // Both come from a query string in the end (?page=, ?pageSize=), so they're
  // clamped and NaN-guarded here rather than trusted — a non-numeric value
  // would otherwise poison the .range() arithmetic.
  const page = clampInt(filters.page, 1, 1, Number.MAX_SAFE_INTEGER);
  const size = clampInt(filters.pageSize, PAGE_SIZE, 1, MAX_PAGE_SIZE);
  const from = (page - 1) * size;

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
    return { items: await withVariantPrices(scored.slice(from, from + size)), total: count ?? scored.length };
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

  // Stable tiebreaker. Every sort key above has duplicates (many products share
  // a rating or a price), and Postgres gives no guaranteed order between equal
  // rows — so without this, consecutive pages of the same listing can repeat a
  // product or skip one. Matters most for the homepage all-products feed, which
  // pages through the whole catalogue as the shopper scrolls.
  q = q.order("id", { ascending: true });

  q = q.range(from, from + size - 1);

  const { data, count, error } = await q;
  if (error) throw error;
  return { items: await withVariantPrices(((data ?? []) as unknown as Row[]).map(mapRow)), total: count ?? 0 };
}

/**
 * Storefront cards for these ids, in the order given — the personalised
 * homepage feed ranks ids first and fetches cards per page. Same visibility
 * rules as every listing (approved, visible, in stock, B2C), so anything that
 * went out of stock or offline since the ranking simply drops out.
 */
export async function getProductsByIds(ids: string[]): Promise<Product[]> {
  const wanted = [...new Set(ids)].slice(0, MAX_PAGE_SIZE * 3);
  if (wanted.length === 0) return [];
  let q = supabasePublic().from("products").select(SELECT).in("id", wanted);
  q = applyStorefrontVisibility(q);
  const { data, error } = await q;
  if (error) throw error;
  const byId = new Map(((data ?? []) as unknown as Row[]).map(r => [r.id, mapRow(r)]));
  const ordered = wanted.map(id => byId.get(id)).filter((p): p is Product => !!p);
  return withVariantPrices(ordered);
}

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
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

/**
 * Attach each listing's variant price range, for "From ₹…" on cards.
 *
 * One query for the whole page. Cookieless service-role client: the anon
 * storefront role cannot read product_variants (066), and this runs inside
 * cached and ISR renders that must not touch cookies. A variant with no price
 * of its own sells at the listing's price, as it does in the cart.
 */
async function withVariantPrices(items: Product[]): Promise<Product[]> {
  if (items.length === 0) return items;
  const { data, error } = await supabaseAdmin()
    .from("product_variants")
    .select("product_id, price")
    .in("product_id", items.map(p => p.id));
  // Prices are decoration here; a failed lookup must not blank the listing.
  if (error || !data) return items;
  const byProduct = new Map<string, number[]>();
  for (const v of data as Array<{ product_id: string; price: number | null }>) {
    const list = byProduct.get(v.product_id) ?? [];
    // A variant priced 0 is a data error, not a free item: quote the listing price.
    list.push(v.price != null && v.price > 0 ? v.price : Number.NaN);
    byProduct.set(v.product_id, list);
  }
  return items.map(p => {
    const prices = byProduct.get(p.id)?.map(x => (Number.isFinite(x) ? x : p.price));
    if (!prices?.length) return p;
    return { ...p, variant_price_min: Math.min(...prices), variant_price_max: Math.max(...prices) };
  });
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
    return withVariantPrices(((data ?? []) as unknown as Row[]).map(mapRow));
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
  // for the page body and Product structured data, plus `variant_group_id`
  // to find this listing's variation siblings (migration 051) and
  // `warranty_months` for the cover a buyer is promised (migration 058).
  const { data, error } = await sb
    .from("products")
    .select(`${SELECT}, description, variant_group_id, variant_label, warranty_months, seller_id, size_chart, return_policy, return_window_days`)
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as unknown as Row & {
    description: string | null;
    variant_group_id: string | null;
    variant_label: string | null;
    warranty_months: number | null;
    seller_id: string | null;
    size_chart: SizeChart | null;
    return_policy: ReturnPolicy;
    return_window_days: number;
  };
  // Per spec: not approved + visible → 404. Out of stock is rendered, not 404.
  // B2B-only listings (b2c_available=false) are also 404 on the customer surface.
  if (row.approval_status !== "approved" || !row.visible || !row.b2c_available) return null;

  const { data: variantRows, error: variantErr } = await sb
    .from("product_variants")
    .select("id, attributes, sku, price, mrp, stock, images")
    .eq("product_id", row.id)
    .order("created_at", { ascending: true });
  if (variantErr) throw variantErr;
  const variants = (variantRows ?? []) as ProductVariant[];

  const [siblings, seller] = await Promise.all([
    getVariantGroupSiblings(row.variant_group_id, row.id),
    getProductSeller(row.seller_id)
  ]);

  return {
    ...mapRow(row),
    description: row.description,
    variant_label: row.variant_label,
    warranty_months: row.warranty_months,
    size_chart: row.size_chart,
    return_policy: row.return_policy,
    return_window_days: row.return_window_days,
    seller,
    ...(variants.length > 0 ? { variants } : {}),
    ...(siblings.length > 0 ? { siblings } : {})
  };
}

/**
 * Who sells a listing, for the product page's "Sold by". Public identity only
 * (business name, code, pickup city, joining year, whether the GSTIN is
 * proved) — never contact details. Joined in TypeScript: nothing has a foreign
 * key to `sellers`, so a PostgREST embed would fail the whole product query.
 */
async function getProductSeller(sellerId: string | null): Promise<ProductSeller | null> {
  if (!sellerId) return null;
  const [{ data, error }, scope] = await Promise.all([
    supabaseAdmin()
      .from("sellers")
      .select("business_name, seller_code, pickup_city, gst_verified_at, created_at")
      .eq("user_id", sellerId)
      .maybeSingle(),
    // Where GST law lets them deliver (migration 102). A failure here must not
    // take the product page down; checkout enforces the rule regardless.
    getSellerSupplyScopes([sellerId])
      .then(m => m.get(sellerId) ?? null)
      .catch(() => null)
  ]);
  if (error || !data) return null;
  const s = data as { business_name: string; seller_code: string | null; pickup_city: string | null; gst_verified_at: string | null; created_at: string | null };
  const city = s.pickup_city?.trim();
  return {
    name: s.business_name,
    code: s.seller_code,
    // Title-cased: pickup cities are typed free-hand ("ashoknagar Kalyangarh").
    ships_from: city ? city.replace(/\b\p{Ll}/gu, c => c.toUpperCase()) : null,
    since: s.created_at ? new Date(s.created_at).getFullYear() : null,
    gst_verified: !!s.gst_verified_at,
    delivers_only_within: scope?.own_state_only ? (scope.state_name ?? null) : null
  };
}

/**
 * The other listings in this product's variation group (migration 051), for
 * the PDP "Similar Products" strip.
 *
 * Deliberately applies only THREE of the four storefront visibility rules —
 * approved, visible and B2C — and not `stock > 0`:
 *
 *   - The PDP renders an out-of-stock product rather than 404ing it. Filtering
 *     on stock here would drop the CURRENT product from its own strip, so
 *     nothing would be highlighted on exactly the pages where a buyer most
 *     needs to see the other variations.
 *   - An out-of-stock sibling is still worth showing: it tells the buyer the
 *     variation exists, and its page renders honestly as unavailable.
 *
 * The other three rules are non-negotiable — those listings are 404s on the
 * customer surface, so linking to them would be a dead end. Because each
 * member is approved independently, a partially-visible group is routine and
 * not an error.
 *
 * Returns [] for a standalone product and for a group reduced to a single
 * visible member — one thumbnail is not a choice.
 */
async function getVariantGroupSiblings(
  groupId: string | null,
  currentId: string
): Promise<VariantGroupSibling[]> {
  if (!groupId) return [];
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("products")
    .select("id, slug, name, price, mrp, stock, images, variant_label")
    .eq("variant_group_id", groupId)
    .eq("approval_status", "approved")
    .eq("visible", true)
    .eq("b2c_available", true)
    .order("created_at", { ascending: true })
    .limit(MAX_VARIANT_GROUP_SIZE);
  if (error) throw error;

  const rows = (data ?? []) as Array<{
    id: string; slug: string; name: string; price: number; mrp: number; stock: number;
    images: string[] | null; variant_label: string | null;
  }>;
  if (rows.length < 2) return [];

  return rows.map(r => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    price: r.price,
    mrp: r.mrp,
    image: r.images?.[0] ?? null,
    // Falls back to the product name: a group minted before its original was
    // labelled would otherwise render a nameless thumbnail.
    label: r.variant_label?.trim() || r.name,
    in_stock: r.stock > 0,
    is_current: r.id === currentId
  }));
}
