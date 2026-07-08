import { Suspense } from "react";
import { B2BFilterRail } from "@/features/b2b/components/B2BFilterRail";
import { B2BCatalogGrid } from "@/features/b2b/components/B2BCatalogGrid";
import { getB2BCatalogFacets } from "@/features/b2b/portal";

export const dynamic = "force-dynamic";

export default async function B2BProductsPage() {
  const { brands, categories } = await getB2BCatalogFacets();
  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-2xl md:text-3xl tracking-tight">Wholesale catalog</h1>
        <p className="text-[13px] text-ink-500 mt-1">
          Bulk pricing on every product — the price shown updates with your quantity tier.
        </p>
      </header>
      <div className="flex gap-5 items-start">
        <Suspense fallback={<div className="text-sm text-ink-500">Loading filters…</div>}>
          <B2BFilterRail brands={brands} categories={categories} />
        </Suspense>
        <div className="flex-1">
          <Suspense fallback={<div className="text-sm text-ink-500">Loading catalog…</div>}>
            <B2BCatalogGrid />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
