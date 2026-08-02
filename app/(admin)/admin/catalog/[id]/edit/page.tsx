import { notFound } from "next/navigation";
import { getAdminCatalogProduct, getCatalogFormOptions } from "@/features/admin/catalog";
import { getCategoryTaxonomy } from "@/features/categories/server";
import { CatalogProductForm } from "@/features/admin/components/CatalogProductForm";
import { CatalogActiveButton } from "../../CatalogActiveButton";

export default async function EditCatalogProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [product, { brands, categories }, taxonomy] = await Promise.all([
    getAdminCatalogProduct(id),
    getCatalogFormOptions(),
    getCategoryTaxonomy()
  ]);
  if (!product) notFound();
  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Edit catalog product</h1>
          <p className="text-sm text-ink-600 mt-1">
            {product.active ? "Live in catalog" : "Retired"} · {product.approval_status}
          </p>
        </div>
        <CatalogActiveButton id={product.id} active={product.active} />
      </header>
      <CatalogProductForm existing={product} updateUrl={`/api/admin/catalog/${id}`} redirectTo="/admin/catalog" brands={brands} categories={categories} taxonomy={taxonomy} />
    </div>
  );
}
