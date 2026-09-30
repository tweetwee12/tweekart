import { notFound } from "next/navigation";
import { requireAdmin } from "@/features/admin/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { getBrandAndCategoryOptions, getProductVariantDrafts } from "@/features/admin/reference-data";
import { getCategoryTaxonomy } from "@/features/categories/server";
import { ProductForm } from "@/features/seller/components/ProductForm";
import { toPackageNumber, type PackageSize } from "@/lib/shipping-package";
import { toWarrantyMonths } from "@/lib/warranty";
import { AdminCatalogToggleButton } from "@/features/admin/components/AdminCatalogToggleButton";
import type { SizeChart } from "@/lib/size-chart";
import type { ReturnPolicy } from "@/lib/return-policy";

export const dynamic = "force-dynamic";

export default async function AdminEditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return null;
  const { id } = await params;

  const sb = await supabaseServer();
  const { data } = await sb
    .from("products")
    .select(`
      id, slug, name, description, condition, price, mrp, stock, images, videos, specs,
      approval_status, visible, cod_available, is_catalog_template,
      b2b_moq, b2b_available, b2c_available, sku, hsn_code,
      package_size, package_length_cm, package_width_cm, package_height_cm, package_weight_kg,
      warranty_months, size_chart, return_policy, return_window_days,
      rejection_reason, submitted_at, rejected_at, seller_id,
      category:categories(slug, name), brand:brands(slug, name)
    `)
    .eq("id", id)
    .maybeSingle();

  // Variants come along because saving REPLACES the listing's whole variant
  // set — without them here, editing a listing deletes every size it sells.
  const [{ brands, categories }, taxonomy, variants] = await Promise.all([
    getBrandAndCategoryOptions(),
    getCategoryTaxonomy(),
    getProductVariantDrafts(id)
  ]);
  if (!data) notFound();
  const product = data as unknown as {
    id: string; slug: string; name: string; description: string; condition: "new" | "refurbished";
    price: number; mrp: number; stock: number; images: string[]; videos: string[]; specs: Record<string, string>;
    approval_status: "pending" | "approved" | "rejected"; visible: boolean; cod_available: boolean; is_catalog_template: boolean;
    rejection_reason: string | null; submitted_at: string | null; rejected_at: string | null;
    seller_id: string | null;
    b2b_moq: number | null;
    b2b_available: boolean;
    b2c_available: boolean;
    sku: string | null;
    hsn_code: string | null;
    package_size: PackageSize | null;
    // numeric columns arrive as strings — see toPackageNumber().
    package_length_cm: number | string | null;
    package_width_cm: number | string | null;
    package_height_cm: number | string | null;
    package_weight_kg: number | string | null;
    warranty_months: number | null;
    size_chart: SizeChart | null;
    return_policy: ReturnPolicy;
    return_window_days: number;
    category: { slug: string; name: string } | null;
    brand: { slug: string; name: string } | null;
  };

  return (
    <div className="space-y-5">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">{product.name}</h1>
          <p className="text-sm text-ink-600 mt-1">Admin edit — changes are audit-logged.</p>
        </div>
        <AdminCatalogToggleButton
          id={product.id}
          isTemplate={product.is_catalog_template}
          approved={product.approval_status === "approved"}
        />
      </header>
      <ProductForm
        brands={brands}
        categories={categories}
        taxonomy={taxonomy}
        allowNewBrand
        estimateUrl={`/api/admin/shipping-estimate${product.seller_id ? `?seller_id=${product.seller_id}` : ""}`}
        existing={{
          id: product.id,
          slug: product.slug,
          name: product.name,
          description: product.description,
          category: product.category?.name ?? "",
          category_slug: product.category?.slug ?? "",
          brand_slug: product.brand?.slug ?? null,
          condition: product.condition,
          channel: product.b2b_available ? "b2b" : "b2c",
          price: product.price,
          mrp: product.mrp,
          stock: product.stock,
          images: product.images,
          videos: product.videos,
          specs: product.specs,
          approval_status: product.approval_status,
          visible: product.visible,
          rejection_reason: product.rejection_reason,
          submitted_at: product.submitted_at,
          rejected_at: product.rejected_at,
          b2b_moq: product.b2b_moq,
          sku: product.sku,
          hsn_code: product.hsn_code,
          package_size: product.package_size,
          package_length_cm: toPackageNumber(product.package_length_cm),
          package_width_cm: toPackageNumber(product.package_width_cm),
          package_height_cm: toPackageNumber(product.package_height_cm),
          package_weight_kg: toPackageNumber(product.package_weight_kg),
          warranty_months: toWarrantyMonths(product.warranty_months),
          size_chart: product.size_chart,
          return_policy: product.return_policy,
          return_window_days: product.return_window_days,
          variants
        }}
        updateUrl={`/api/admin/products/${product.id}`}
        uploadUrl="/api/admin/products/upload-url"
        redirectTo="/admin/products?status=all"
        submitLabel="Save changes"
        helperText="Edits go live immediately. The COD and visibility toggles override seller settings."
        adminFlags={{ cod_available: product.cod_available, visible: product.visible }}
      />
    </div>
  );
}
