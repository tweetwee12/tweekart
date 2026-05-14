import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { ChevronRight } from "lucide-react";
import { CartProvider } from "@/features/cart/CartProvider";
import { CartDrawer } from "@/features/cart/components/CartDrawer";
import { getAuthUserId } from "@/features/cart/server";
import { ProductCard } from "@/features/products/components/ProductCard";
import { FilterRail } from "@/features/products/components/FilterRail";
import { listProducts, getFilterFacets } from "@/features/products/queries";
import type { Condition, ListingFilters } from "@/lib/types";

export const dynamic = "force-dynamic";

type RawParams = Record<string, string | string[] | undefined>;

function toArr(v: string | string[] | undefined): string[] | undefined {
  if (v == null) return undefined;
  return Array.isArray(v) ? v : [v];
}

function parseFilters(sp: RawParams): ListingFilters {
  const condRaw = toArr(sp.condition);
  const condition = condRaw?.filter((c): c is Condition => c === "new" || c === "refurbished");
  const sort = (sp.sort as ListingFilters["sort"]) ?? "relevance";
  return {
    q: typeof sp.q === "string" ? sp.q : undefined,
    brand: toArr(sp.brand),
    processor: toArr(sp.processor),
    condition: condition?.length ? condition : undefined,
    priceMin: sp.priceMin ? Number(sp.priceMin) : undefined,
    priceMax: sp.priceMax ? Number(sp.priceMax) : undefined,
    category: typeof sp.category === "string" ? sp.category : undefined,
    sort,
    page: sp.page ? Number(sp.page) : 1
  };
}

export default async function ListingPage({
  searchParams
}: {
  searchParams: Promise<RawParams>;
}) {
  const sp = await searchParams;
  const filters = parseFilters(sp);
  const [{ items, total }, facets, isAuthUserId] = await Promise.all([
    listProducts(filters),
    getFilterFacets(),
    getAuthUserId()
  ]);
  const isAuth = !!isAuthUserId;
  const categoryName = filters.category
    ? facets.categories.find(c => c.slug === filters.category)?.name ?? filters.category
    : null;

  return (
    <CartProvider isAuth={isAuth}>
      <TopNav />
      <main className="bg-[var(--bg-page)] min-h-screen">
        <div className="max-w-[1280px] mx-auto px-6 py-6">
          <nav className="text-xs text-ink-500 flex items-center gap-1.5 mb-3.5" aria-label="Breadcrumb">
            <a>Home</a>
            <ChevronRight size={12} strokeWidth={1.75} />
            <a>Electronics</a>
            <ChevronRight size={12} strokeWidth={1.75} />
            <span className="text-ink-900 font-semibold">{categoryName ?? "All"}</span>
          </nav>

          <div className="flex justify-between items-baseline mb-5">
            <div>
              <h1 className="font-display font-extrabold text-3xl tracking-tight">
                {filters.q ? `Results for "${filters.q}"` : categoryName ?? "All products"}
              </h1>
              <p className="text-[13px] text-ink-500 mt-1">
                {total} {total === 1 ? "product" : "products"} · sorted by {filters.sort}
              </p>
            </div>
            <form>
              {/* Preserve other params on sort change */}
              {Object.entries(sp).flatMap(([k, v]) => {
                if (k === "sort" || k === "page") return [];
                return toArr(v)?.map((val, i) => <input key={`${k}-${i}`} type="hidden" name={k} value={val} />) ?? [];
              })}
              <select
                name="sort"
                defaultValue={filters.sort}
                className="h-10 border border-ink-200 rounded-md px-3 bg-white font-ui text-sm outline-none"
                // Submit on change without JS via formAction is non-trivial; we keep it simple — see FilterRail for client-driven URL updates.
              >
                <option value="relevance">Sort: Relevance</option>
                <option value="price-asc">Price: low to high</option>
                <option value="price-desc">Price: high to low</option>
                <option value="discount">Biggest discount</option>
                <option value="new">New arrivals</option>
              </select>
            </form>
          </div>

          <div className="flex gap-6 items-start">
            <FilterRail categories={facets.categories} brands={facets.brands} />
            <div className="flex-1">
              {items.length === 0 ? (
                <div className="bg-white border border-ink-200 rounded-lg p-12 text-center">
                  <p className="font-display font-bold text-lg">No products match your filters.</p>
                  <p className="text-sm text-ink-500 mt-1">Try widening the price range or removing brand filters.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {items.map(p => (
                    <ProductCard key={p.id} p={p} />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
      <Footer />
      <CartDrawer />
    </CartProvider>
  );
}
