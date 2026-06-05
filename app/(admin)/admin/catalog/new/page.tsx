import { CatalogProductForm } from "@/features/admin/components/CatalogProductForm";

export default function NewCatalogProductPage() {
  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">New catalog product</h1>
        <p className="text-sm text-ink-600 mt-1">
          Admin-owned. Goes live as approved &amp; active; sellers attach offers (price &amp; stock) to it.
        </p>
      </header>
      <CatalogProductForm createUrl="/api/admin/catalog" redirectTo="/admin/catalog" />
    </div>
  );
}
