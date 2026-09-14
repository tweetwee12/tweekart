import Link from "next/link";
import { listAllCmsSections } from "@/features/admin/server";
import { getBrandAndCategoryOptions } from "@/features/admin/reference-data";
import { CmsSectionManager } from "@/features/admin/components/CmsSectionManager";
import { CategoryRailsManager } from "@/features/admin/components/CategoryRailsManager";
import { CategoryStripManager } from "@/features/admin/components/CategoryStripManager";
import { HeroSlidesManager } from "@/features/admin/components/HeroSlidesManager";
import { PromoBannerManager } from "@/features/admin/components/PromoBannerManager";
import { B2BPromoManager } from "@/features/admin/components/B2BPromoManager";
import { B2B_PROMO_KIND } from "@/features/b2b/promo";
import type { HeroPayload, CategoryCardsPayload, B2BPromoPayload, DualBannerPayload } from "@/features/cms/types";

export const dynamic = "force-dynamic";

export default async function AdminCmsPage() {
  const [homeSections, b2bSections, { categories }] = await Promise.all([
    listAllCmsSections("home"),
    listAllCmsSections("b2b_home"),
    getBrandAndCategoryOptions()
  ]);
  const b2bPromo = b2bSections.find(s => s.kind === B2B_PROMO_KIND) as
    | { id: string; payload: B2BPromoPayload }
    | undefined;
  const hero = homeSections.find(s => s.kind === "hero") as
    | { id: string; payload: HeroPayload }
    | undefined;
  const strip = homeSections.find(s => s.kind === "category_strip") as
    | { id: string; payload: CategoryCardsPayload }
    | undefined;
  const promos = homeSections.filter(s => s.kind === "dual_banner") as {
    id: string;
    payload: DualBannerPayload;
  }[];
  const rails = homeSections.filter(s => s.kind === "category_products") as Parameters<
    typeof CategoryRailsManager
  >[0]["initial"];

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">CMS</h1>
        <p className="text-sm text-ink-600 mt-1">
          Homepage slider, section order, and visibility. Changes are audit-logged.
        </p>
      </header>
      <HeroSlidesManager sectionId={hero?.id ?? null} payload={hero?.payload ?? {}} />
      {promos.length === 0 ? (
        <PromoBannerManager sectionId={null} payload={{ banners: [] }} />
      ) : (
        promos.map((p, i) => (
          <PromoBannerManager
            key={p.id}
            sectionId={p.id}
            payload={p.payload}
            label={promos.length > 1 ? `Promo banner slider #${i + 1}` : undefined}
          />
        ))
      )}
      <CategoryStripManager sectionId={strip?.id ?? null} payload={strip?.payload ?? { cards: [] }} categories={categories} />
      <CategoryRailsManager initial={rails} categories={categories} />
      <CmsSectionManager
        surface="home"
        initial={homeSections as Parameters<typeof CmsSectionManager>[0]["initial"]}
      />
      <B2BPromoManager sectionId={b2bPromo?.id ?? null} banners={b2bPromo?.payload?.banners ?? []} />
      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base">Mobile category page</h2>
        <p className="text-[12px] text-ink-500 mt-1 max-w-2xl">
          The <code>/categories</code> page now renders the real category tree straight from{" "}
          <Link href="/admin/categories" className="font-semibold text-orange-600 hover:text-orange-700">
            Categories
          </Link>
          . Add a sub-category under a main there and it appears as a tile — names, images and order
          all come from that one place, so there is nothing to keep in sync here any more.
        </p>
      </section>
    </div>
  );
}
