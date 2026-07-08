import Link from "next/link";
import { listB2BCatalog, getB2BPromoBanners, getB2BHeroSlides, getB2BCategoryStripCards } from "@/features/b2b/portal";
import { HeroCarousel } from "@/features/cms/components/HeroCarousel";
import { B2BHero } from "@/features/b2b/components/B2BHero";
import { B2BCategoryStrip } from "@/features/b2b/components/B2BCategoryStrip";
import { B2BPromoBanner } from "@/features/b2b/components/B2BPromoBanner";
import { B2BProductRow } from "@/features/b2b/components/B2BProductRow";

// B2B home — storefront-style landing (hero + category strip + wholesale product
// rows). Access is gated by the parent (b2b) layout. Dynamic: reads the catalog
// through the user-scoped client.
export const dynamic = "force-dynamic";

const ROW_SIZE = 12;
const MAX_CATEGORY_ROWS = 4;

export default async function B2BHomePage() {
  const [{ items: products }, promoBanners, heroSlides, categories] = await Promise.all([
    // Pull a wide slice so the featured + per-category rows have enough to draw from.
    listB2BCatalog({ pageSize: 60 }),
    getB2BPromoBanners(),
    getB2BHeroSlides(),
    getB2BCategoryStripCards()
  ]);

  // Per-category product rows are derived from the catalog; the category strip
  // itself mirrors the homepage (categories var above).
  const nameBySlug = new Map<string, string>();
  const bySlug = new Map<string, typeof products>();
  for (const p of products) {
    if (!p.category_slug) continue;
    if (!nameBySlug.has(p.category_slug)) nameBySlug.set(p.category_slug, p.category);
    const arr = bySlug.get(p.category_slug) ?? [];
    arr.push(p);
    bySlug.set(p.category_slug, arr);
  }
  const featured = products.slice(0, ROW_SIZE);
  const categoryRows = Array.from(bySlug.entries())
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, MAX_CATEGORY_ROWS)
    .map(([slug, arr]) => ({ slug, name: nameBySlug.get(slug) ?? slug, products: arr.slice(0, ROW_SIZE) }));

  return (
    <div className="pb-16">
      {heroSlides.length > 0 ? <HeroCarousel slides={heroSlides} /> : <B2BHero />}
      <B2BCategoryStrip categories={categories} />
      <B2BPromoBanner banners={promoBanners} />

      {products.length === 0 ? (
        <section className="max-w-[1280px] mx-auto px-4 md:px-6 mt-12">
          <div className="bg-white border border-ink-200 rounded-lg p-12 text-center">
            <p className="font-display font-bold text-lg">No wholesale products are live yet.</p>
            <p className="text-sm text-ink-500 mt-1">
              Check back soon, or{" "}
              <Link href="/b2b/products" className="text-orange-600 font-semibold hover:underline">
                browse the catalog
              </Link>
              .
            </p>
          </div>
        </section>
      ) : (
        <>
          <B2BProductRow
            title="Featured wholesale"
            eyebrow="Bulk deals"
            viewAllHref="/b2b/products"
            products={featured}
          />
          {categoryRows.map(r => (
            <B2BProductRow
              key={r.slug}
              title={r.name}
              eyebrow="Category"
              viewAllHref={`/b2b/products?category=${r.slug}`}
              products={r.products}
            />
          ))}
        </>
      )}
    </div>
  );
}
