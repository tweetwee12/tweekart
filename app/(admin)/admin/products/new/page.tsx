import { ProductForm } from "@/features/seller/components/ProductForm";

export default function NewAdminProductPage() {
  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Add product</h1>
        <p className="text-sm text-ink-600 mt-1">
          Admin-added products skip seller review — they go live as approved and visible immediately.
        </p>
      </header>
      <ProductForm
        createUrl="/api/admin/products"
        uploadUrl="/api/admin/products/upload-url"
        redirectTo="/admin/products?status=approved"
        submitLabel="Publish product"
        helperText="Listed under the Tweekart Platform seller. Audit-logged on creation."
      />
    </div>
  );
}
