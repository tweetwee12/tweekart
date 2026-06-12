import { listAllCmsSections } from "@/features/admin/server";
import { getBrandAndCategoryOptions } from "@/features/admin/reference-data";
import { CmsSectionManager } from "@/features/admin/components/CmsSectionManager";
import { CategoryRailsManager } from "@/features/admin/components/CategoryRailsManager";
import { CategoryStripManager } from "@/features/admin/components/CategoryStripManager";
import { HeroSlidesManager } from "@/features/admin/components/HeroSlidesManager";
import type { HeroPayload, CategoryCardsPayload } from "@/features/cms/types";

export const dynamic = "force-dynamic";

export default async function AdminCmsPage() {
  const [homeSections, { categories }] = await Promise.all([
    listAllCmsSections("home"),
    getBrandAndCategoryOptions()
  ]);
  const hero = homeSections.find(s => s.kind === "hero") as
    | { id: string; payload: HeroPayload }
    | undefined;
  const strip = homeSections.find(s => s.kind === "category_strip") as
    | { id: string; payload: CategoryCardsPayload }
    | undefined;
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
      <CategoryStripManager sectionId={strip?.id ?? null} payload={strip?.payload ?? { cards: [] }} />
      <CategoryRailsManager initial={rails} categories={categories} />
      <CmsSectionManager
        surface="home"
        initial={homeSections as Parameters<typeof CmsSectionManager>[0]["initial"]}
      />
    </div>
  );
}
