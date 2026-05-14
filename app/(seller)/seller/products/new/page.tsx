import { requireSeller } from "@/features/seller/auth";
import { ProductForm } from "@/features/seller/components/ProductForm";

export default async function NewSellerProductPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  return (
    <div className="space-y-5">
      <h1 className="font-display font-extrabold text-3xl tracking-tight">Add product</h1>
      <ProductForm />
    </div>
  );
}
