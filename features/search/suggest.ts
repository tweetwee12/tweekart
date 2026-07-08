import "server-only";
import { supabasePublic } from "@/lib/supabase/public";

// Typeahead suggestions for the storefront search box. Cookieless (reads only
// public catalog tables) so the endpoint can be edge-cached. Returns a few
// product-name matches plus matching category and brand keywords.
export type SearchSuggestions = {
  products: { slug: string; name: string; price: number; image: string | null; category: string | null }[];
  categories: { slug: string; name: string }[];
  brands: { slug: string; name: string }[];
};

const EMPTY: SearchSuggestions = { products: [], categories: [], brands: [] };

type ProductRow = {
  slug: string;
  name: string;
  price: number;
  images: string[] | null;
  category: { slug: string; name: string } | null;
};

export async function getSearchSuggestions(raw: string): Promise<SearchSuggestions> {
  // Strip characters that would act as ILIKE wildcards or break PostgREST parsing.
  const q = raw.replace(/[%_,()]/g, " ").trim();
  if (q.length < 2) return EMPTY;

  const sb = supabasePublic();
  const tokens = q.split(/\s+/).slice(0, 6);

  // Every token must appear in the product name (AND) — chained .ilike is ANDed.
  let pq = sb
    .from("products")
    .select("slug, name, price, images, category:categories(slug, name)")
    .eq("approval_status", "approved")
    .eq("visible", true)
    .gt("stock", 0)
    .eq("b2c_available", true);
  for (const t of tokens) pq = pq.ilike("name", `%${t}%`);
  pq = pq.order("rating_avg", { ascending: false }).order("review_count", { ascending: false }).limit(6);

  const [prods, cats, brands] = await Promise.all([
    pq,
    sb.from("categories").select("slug, name").ilike("name", `%${q}%`).order("name").limit(4),
    sb.from("brands").select("slug, name").ilike("name", `%${q}%`).order("name").limit(4)
  ]);

  const products = ((prods.data ?? []) as unknown as ProductRow[]).map(p => ({
    slug: p.slug,
    name: p.name,
    price: p.price,
    image: Array.isArray(p.images) && p.images[0] ? p.images[0] : null,
    category: p.category?.name ?? null
  }));

  return {
    products,
    categories: (cats.data ?? []) as { slug: string; name: string }[],
    brands: (brands.data ?? []) as { slug: string; name: string }[]
  };
}
