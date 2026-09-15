import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { TopNav } from "@/components/TopNav";
import { StorefrontFooter } from "@/components/StorefrontFooter";
import { JsonLd } from "@/components/JsonLd";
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
import { SITE_URL, absoluteUrl } from "@/lib/seo";
import type { Condition, ListingFilters } from "@/lib/types";

export const dynamic = "force-dynamic";

type RawParams = Record<string, string | string[] | undefined>;

function toArr(v: string | string[] | undefined): string[] | undefined {
  if (v == null) return undefined;
  return Array.isArray(v) ? v : [v];
}

// True when the request carries any facet beyond pagination — those permutations
// are noindex,follow to keep the crawlable surface to the clean category URL.
function hasFacets(sp: RawParams): boolean {
  return ["brand", "processor", "condition", "priceMin", "priceMax", "sort", "q"].some(k => sp[k] != null);
}

function parseFilters(sp: RawParams, categorySlug: string): ListingFilters {
  const condRaw = toArr(sp.condition);
  const condition = condRaw?.filter((c): c is Condition => c === "new" || c === "refurbished");
  return {
    brand: toArr(sp.brand),
    processor: toArr(sp.processor),
    condition: condition?.length ? condition : undefined,
    priceMin: sp.priceMin ? Number(sp.priceMin) : undefined,
    priceMax: sp.priceMax ? Number(sp.priceMax) : undefined,
    category: categorySlug,
    sort: (sp.sort as ListingFilters["sort"]) ?? "relevance",
    page: sp.page ? Number(sp.page) : 1
  };
}

async function findCategory(slug: string) {
  const { categories } = await getFilterFacets();
  return categories.find(c => c.slug === slug) ?? null;
}

export async function generateMetadata({
  params,
  searchParams
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<RawParams>;
}): Promise<Metadata> {
  const { slug } = await params;
  const category = await findCategory(slug);
  if (!category) return {};
  const sp = await searchParams;
  const page = sp.page ? Number(sp.page) : 1;

  const title = `Refurbished & New ${category.name} Online`;
  const description = `Shop ${category.name.toLowerCase()} at Tweekart — certified new & refurbished ${category.name.toLowerCase()} with warranty, easy returns, and cash on delivery across India. Compare prices and buy online.`;
  // Canonical = clean category URL; only pagination is a distinct canonical.
  const canonical = page > 1 ? `/category/${slug}?page=${page}` : `/category/${slug}`;
  const indexable = !hasFacets(sp);

  return {
    title,
    description,
    alternates: { canonical },
    robots: indexable ? undefined : { index: false, follow: true },
    openGraph: { type: "website", title: `${title} · Tweekart`, description, url: absoluteUrl(canonical) }
  };
}

export default async function CategoryPage({
  params,
  searchParams
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<RawParams>;
}) {
  const { slug } = await params;
  const category = await findCategory(slug);
  if (!category) notFound();

  const sp = await searchParams;
  const filters = parseFilters(sp, slug);
  const [{ items, total }, facets, isAuthUserId] = await Promise.all([
    listProducts(filters),
    getFilterFacets(),
    getAuthUserId()
  ]);
  const isAuth = !!isAuthUserId;
  const page = filters.page ?? 1;

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
      { "@type": "ListItem", position: 2, name: category.name, item: absoluteUrl(`/category/${slug}`) }
    ]
  };

  // CollectionPage with an ItemList of product URLs only — embedding full
  // Product/Offer markup on a listing page risks a manual action.
  const collectionLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `${category.name} — Tweekart`,
    url: absoluteUrl(`/category/${slug}`),
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: items.length,
      itemListElement: items.map((p, i) => ({
        "@type": "ListItem",
        position: (page - 1) * PAGE_SIZE + i + 1,
        url: absoluteUrl(`/products/${p.slug}`),
        name: p.name
      }))
    }
  };

  return (
    <CartProvider isAuth={isAuth}>
      <WishlistProvider isAuth={isAuth}>
        <JsonLd data={[breadcrumbLd, collectionLd]} />
        <TopNav />
        <main className="bg-[var(--bg-page)] min-h-screen">
          <div className="max-w-[1280px] mx-auto px-4 md:px-6 pt-4 md:pt-6 pb-24 md:pb-6">
            <nav className="hidden md:flex text-xs text-ink-500 items-center gap-1.5 mb-3.5" aria-label="Breadcrumb">
              <Link href="/" className="hover:text-orange-600">Home</Link>
              <ChevronRight size={12} strokeWidth={1.75} />
              <Link href="/products" className="hover:text-orange-600">All products</Link>
              <ChevronRight size={12} strokeWidth={1.75} />
              <span className="text-ink-900 font-semibold">{category.name}</span>
            </nav>

            <div className="flex justify-between items-baseline mb-2 gap-4 flex-wrap">
              <div>
                <h1 className="font-display font-extrabold text-2xl md:text-3xl tracking-tight">{category.name}</h1>
                <p className="text-[13px] text-ink-500 mt-1">
                  {total} {total === 1 ? "product" : "products"} · sorted by {sortLabel(filters.sort ?? "relevance").toLowerCase()}
                </p>
              </div>
              <div className="hidden md:block">
                <SortSelect value={filters.sort ?? "relevance"} />
              </div>
            </div>

            <p className="hidden md:block text-sm text-ink-600 max-w-3xl mb-5 leading-relaxed">
              Buy {category.name.toLowerCase()} online at Tweekart — every listing is tested and
              certified, covered by warranty, and backed by easy returns and cash on delivery across
              India. Browse new and refurbished {category.name.toLowerCase()} and compare prices from
              trusted sellers.
            </p>

            <div className="flex gap-6 items-start">
              <FilterRail categories={facets.categories} brands={facets.brands} />
              <div className="flex-1">
                {items.length === 0 ? (
                  <div className="bg-white border border-ink-200 rounded-lg p-12 text-center">
                    <p className="font-display font-bold text-lg">No {category.name.toLowerCase()} match your filters.</p>
                    <p className="text-sm text-ink-500 mt-1">Try widening the price range or removing brand filters.</p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3 md:gap-4">
                      {items.map(p => (
                        <ProductCard key={p.id} p={p} />
                      ))}
                    </div>
                    <Pagination currentPage={page} total={total} pageSize={PAGE_SIZE} searchParams={sp} />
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
