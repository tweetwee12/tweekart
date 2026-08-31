import { CatalogProductForm } from "@/features/admin/components/CatalogProductForm";
import { getCatalogFormOptions } from "@/features/admin/catalog";
import { getCategoryTaxonomy } from "@/features/categories/server";

export default async function NewCatalogProductPage() {
  const [{ brands, categories }, taxonomy] = await Promise.all([getCatalogFormOptions(), getCategoryTaxonomy()]);
  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">New catalog product</h1>
        <p className="text-sm text-ink-600 mt-1">
          Admin-owned. Goes live as approved &amp; active; sellers attach offers (price &amp; stock) to it.
        </p>
      </header>
      <CatalogProductForm createUrl="/api/admin/catalog" redirectTo="/admin/catalog" brands={brands} categories={categories} taxonomy={taxonomy} />
    </div>
  );
}
