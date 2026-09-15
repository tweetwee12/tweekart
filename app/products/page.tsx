import Link from "next/link";
import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import { TopNav } from "@/components/TopNav";
import { StorefrontFooter } from "@/components/StorefrontFooter";
import { ChevronRight } from "lucide-react";
import { CartProvider } from "@/features/cart/CartProvider";
import { CartDrawer } from "@/features/cart/components/CartDrawer";
import { getAuthUserId } from "@/features/cart/server";
import { WishlistProvider } from "@/features/wishlist/WishlistContext";
import { ProductCard } from "@/features/products/components/ProductCard";
import { FilterRail } from "@/features/products/components/FilterRail";
import { MobileFilterBar } from "@/features/products/components/MobileFilterBar";
import { SortSelect } from "@/features/products/components/SortSelect";
import { sortLabel } from "@/features/products/sort-labels";
import { Pagination } from "@/features/products/components/Pagination";
import { listProducts, getFilterFacets, PAGE_SIZE } from "@/features/products/queries";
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

export async function generateMetadata({ searchParams }: { searchParams: Promise<RawParams> }): Promise<Metadata> {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : undefined;
  if (q) {
    // Search-result pages carry no standalone search value — keep them out of the index.
    return { title: `Search results for "${q}"`, robots: { index: false, follow: true } };
  }
  const faceted = ["brand", "processor", "condition", "priceMin", "priceMax", "sort", "page"].some(k => sp[k] != null);
  const title = "All products";
  const description =
    "Browse all products on Tweekart — mobiles, electronics, appliances, home, fashion, groceries and more. Certified, warrantied, with easy returns and cash on delivery across India.";
  if (faceted) return { title, description, robots: { index: false, follow: true } };
  return { title, description, alternates: { canonical: "/products" } };
}

export default async function ListingPage({
  searchParams
}: {
  searchParams: Promise<RawParams>;
}) {
  const sp = await searchParams;
  const filters = parseFilters(sp);

  // Category browsing lives at /category/<slug>. Permanently redirect the legacy
  // ?category= form (CMS links, bookmarks, backlinks) to the clean URL, carrying
  // over other filters. A search (?q=) stays here as search results.
  if (filters.category && !filters.q) {
    const rest = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) {
      if (k === "category") continue;
      if (Array.isArray(v)) v.forEach(x => rest.append(k, x));
      else if (v != null) rest.set(k, v);
    }
    const qs = rest.toString();
    permanentRedirect(`/category/${filters.category}${qs ? `?${qs}` : ""}`);
  }
  const [{ items, total }, facets, isAuthUserId] = await Promise.all([
    listProducts(filters),
    getFilterFacets(),
    getAuthUserId()
  ]);
  const isAuth = !!isAuthUserId;
  const category = filters.category ? facets.categories.find(c => c.slug === filters.category) : null;

  return (
    <CartProvider isAuth={isAuth}>
      <WishlistProvider isAuth={isAuth}>
      <TopNav />
      <main className="bg-[var(--bg-page)] min-h-screen">
        <div className="max-w-[1280px] mx-auto px-4 md:px-6 pt-4 md:pt-6 pb-24 md:pb-6">
          <nav className="hidden md:flex text-xs text-ink-500 items-center gap-1.5 mb-3.5" aria-label="Breadcrumb">
            <Link href="/" className="hover:text-orange-600">Home</Link>
            <ChevronRight size={12} strokeWidth={1.75} />
            <Link href="/products" className="hover:text-orange-600">All products</Link>
            {category && (
              <>
                <ChevronRight size={12} strokeWidth={1.75} />
                <span className="text-ink-900 font-semibold">{category.name}</span>
              </>
            )}
            {filters.q && (
              <>
                <ChevronRight size={12} strokeWidth={1.75} />
                <span className="text-ink-900 font-semibold">&ldquo;{filters.q}&rdquo;</span>
              </>
            )}
          </nav>

          <div className="flex justify-between items-baseline mb-5 gap-4 flex-wrap">
            <div>
              <h1 className="font-display font-extrabold text-2xl md:text-3xl tracking-tight">
                {filters.q ? `Results for "${filters.q}"` : category?.name ?? "All products"}
              </h1>
              <p className="text-[13px] text-ink-500 mt-1">
                {total} {total === 1 ? "product" : "products"} · sorted by {sortLabel(filters.sort ?? "relevance").toLowerCase()}
              </p>
            </div>
            <div className="hidden md:block">
              <SortSelect value={filters.sort ?? "relevance"} />
            </div>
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
                <>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3 md:gap-4">
                    {items.map(p => (
                      <ProductCard key={p.id} p={p} />
                    ))}
                  </div>
                  <Pagination
                    currentPage={filters.page ?? 1}
                    total={total}
                    pageSize={PAGE_SIZE}
                    searchParams={sp}
                  />
                </>
              )}
            </div>
          </div>
        </div>
        <MobileFilterBar categories={facets.categories} brands={facets.brands} sort={filters.sort ?? "relevance"} />
      </main>
      <StorefrontFooter />
      <CartDrawer />
      </WishlistProvider>
    </CartProvider>
  );
}
