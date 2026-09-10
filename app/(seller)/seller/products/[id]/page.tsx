import { notFound } from "next/navigation";
import { requireSeller } from "@/features/seller/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { getBrandAndCategoryOptions } from "@/features/admin/reference-data";
import { getCategoryTaxonomy } from "@/features/categories/server";
import { ProductForm } from "@/features/seller/components/ProductForm";

export const dynamic = "force-dynamic";

export default async function EditSellerProductPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  const { id } = await params;

  const sb = await supabaseServer();
  const { data } = await sb
    .from("products")
    .select(`
      id, slug, name, description, condition, price, mrp, stock, images, videos, specs,
      approval_status, visible, rejection_reason, submitted_at, rejected_at,
      b2b_moq, b2b_available, b2c_available, sku, hsn_code, variant_group_id, variant_label,
      category:categories(slug, name), brand:brands(slug, name)
    `)
    .eq("id", id)
    .eq("seller_id", auth.userId)
    .maybeSingle();

  const [{ brands, categories }, taxonomy] = await Promise.all([getBrandAndCategoryOptions(), getCategoryTaxonomy()]);
  if (!data) notFound();
  const product = data as unknown as {
    id: string; slug: string; name: string; description: string; condition: "new" | "refurbished";
    price: number; mrp: number; stock: number; images: string[]; videos: string[]; specs: Record<string, string>;
    approval_status: "pending" | "approved" | "rejected"; visible: boolean;
    rejection_reason: string | null; submitted_at: string | null; rejected_at: string | null;
    b2b_moq: number | null;
    b2b_available: boolean;
    b2c_available: boolean;
    sku: string | null;
    variant_group_id: string | null;
    variant_label: string | null;
    hsn_code: string | null;
    category: { slug: string; name: string } | null;
    brand: { slug: string; name: string } | null;
  };

  return (
    <div className="space-y-5">
      <h1 className="font-display font-extrabold text-3xl tracking-tight">{product.name}</h1>
      <ProductForm
        brands={brands}
        categories={categories}
        taxonomy={taxonomy}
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
          // Passing these turns on the "This variation" field, so a seller can
          // fix a mistyped swatch name (migration 051). The admin and agent
          // edit pages deliberately don't, and don't show it.
          variant_group_id: product.variant_group_id,
          variant_label: product.variant_label
        }}
      />
    </div>
  );
}
