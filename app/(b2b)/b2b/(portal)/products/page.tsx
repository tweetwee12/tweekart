import { Suspense } from "react";
import { B2BFilterRail } from "@/features/b2b/components/B2BFilterRail";
import { B2BCatalogGrid } from "@/features/b2b/components/B2BCatalogGrid";

export const dynamic = "force-dynamic";

export default function B2BProductsPage() {
  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">B2B catalog</h1>
        <p className="text-sm text-ink-600 mt-1">
          Bulk-only products with tier pricing. MOQ and active tier shown per card.
        </p>
      </header>
      <div className="flex gap-5 items-start">
        <Suspense fallback={<div className="text-sm text-ink-500">Loading filters…</div>}>
          <B2BFilterRail />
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
