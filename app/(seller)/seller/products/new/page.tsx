import { requireSeller } from "@/features/seller/auth";
import { getBrandAndCategoryOptions } from "@/features/admin/reference-data";
import { getCategoryTaxonomy } from "@/features/categories/server";
import { NewProductFlow } from "@/features/seller/components/NewProductFlow";

export default async function NewSellerProductPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  const [{ brands, categories }, taxonomy] = await Promise.all([getBrandAndCategoryOptions(), getCategoryTaxonomy()]);
  return (
    <div className="space-y-5">
      <h1 className="font-display font-extrabold text-3xl tracking-tight">Add product</h1>
      <NewProductFlow brands={brands} categories={categories} taxonomy={taxonomy} />
    </div>
  );
}
