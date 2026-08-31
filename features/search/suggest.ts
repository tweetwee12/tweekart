import "server-only";
import { supabasePublic } from "@/lib/supabase/public";
import { supabaseAdmin } from "@/lib/supabase/admin";

// Typeahead suggestions for the storefront search box. Cookieless (reads only
// public catalog tables) so the endpoint can be edge-cached. Returns keyword
// completions plus a few product-name matches and matching category/brand
// keywords.
export type SearchSuggestions = {
  keywords: string[];
  products: { slug: string; name: string; price: number; image: string | null; category: string | null }[];
  categories: { slug: string; name: string }[];
  brands: { slug: string; name: string }[];
};

const EMPTY: SearchSuggestions = { keywords: [], products: [], categories: [], brands: [] };

const MAX_KEYWORDS = 6;

type ProductRow = {
  slug: string;
  name: string;
  price: number;
  images: string[] | null;
  category: { slug: string; name: string } | null;
  brand: { name: string } | null;
};

// Accumulate keyword candidates unique by lower-case, preserving the first
// (nicely-cased) spelling seen, and never echoing the raw query back.
function makeKeywordSet(query: string) {
  const lowerQuery = query.toLowerCase();
  const seen = new Set<string>([lowerQuery]);
  const out: string[] = [];
  return {
    add(term: string | null | undefined) {
      const t = (term ?? "").trim();
      if (t.length < 2 || out.length >= MAX_KEYWORDS) return;
      const key = t.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(t);
    },
    values: () => out
  };
}

// Real, popularity-ranked completions from the search log (migration 030).
// Best relevance, but empty until traffic accrues — so it leads and catalog
// keywords fill the rest. Never throws (RPC may be missing pre-migration).
async function logKeywords(q: string): Promise<string[]> {
  try {
    const { data } = await supabaseAdmin().rpc("keyword_suggestions", { prefix: q, lim: MAX_KEYWORDS });
    return ((data ?? []) as { term: string; hits: number }[]).map(r => r.term).filter(Boolean);
  } catch {
    return [];
  }
}

export async function getSearchSuggestions(raw: string): Promise<SearchSuggestions> {
  // Strip characters that would act as ILIKE wildcards or break PostgREST parsing.
  const q = raw.replace(/[%_,()]/g, " ").trim();
  if (q.length < 2) return EMPTY;

  const sb = supabasePublic();
  const tokens = q.split(/\s+/).slice(0, 6);

  // Every token must appear in the product name (AND) — chained .ilike is ANDed.
  let pq = sb
    .from("products")
    .select("slug, name, price, images, category:categories(slug, name), brand:brands(name)")
    .eq("approval_status", "approved")
    .eq("visible", true)
    .gt("stock", 0)
    .eq("b2c_available", true);
  for (const t of tokens) pq = pq.ilike("name", `%${t}%`);
  pq = pq.order("rating_avg", { ascending: false }).order("review_count", { ascending: false }).limit(6);

  const [prods, cats, brands, logged] = await Promise.all([
    pq,
    sb.from("categories").select("slug, name").ilike("name", `%${q}%`).order("name").limit(4),
    sb.from("brands").select("slug, name").ilike("name", `%${q}%`).order("name").limit(4),
    logKeywords(q)
  ]);

  const productRows = (prods.data ?? []) as unknown as ProductRow[];

  const products = productRows.map(p => ({
    slug: p.slug,
    name: p.name,
    price: p.price,
    image: Array.isArray(p.images) && p.images[0] ? p.images[0] : null,
    category: p.category?.name ?? null
  }));

  const categories = (cats.data ?? []) as { slug: string; name: string }[];
  const brandRows = (brands.data ?? []) as { slug: string; name: string }[];

  // Blend keyword completions: real search-log terms first (they encode intent
  // and popularity), then catalog-derived "Brand + Category" phrases built from
  // the products we actually matched — so every catalog keyword is guaranteed
  // to return results — plus bare category/brand names as a last fill.
  const keywords = makeKeywordSet(q);
  for (const term of logged) keywords.add(term);
  for (const p of productRows) {
    if (p.brand?.name && p.category?.name) keywords.add(`${p.brand.name} ${p.category.name}`);
  }
  for (const c of categories) keywords.add(c.name);
  for (const b of brandRows) keywords.add(b.name);

  return {
    keywords: keywords.values(),
    products,
    categories,
    brands: brandRows
  };
}
