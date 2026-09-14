import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireSeller } from "@/features/seller/auth";
import { getBrandAndCategoryOptions } from "@/features/admin/reference-data";
import { getCategoryTaxonomy } from "@/features/categories/server";
import { getVariationSource } from "@/features/seller/server";
import { NewProductFlow } from "@/features/seller/components/NewProductFlow";
import { ProductForm } from "@/features/seller/components/ProductForm";
import { MAX_VARIANT_GROUP_SIZE } from "@/lib/variant-group";

export default async function NewSellerProductPage({
  searchParams
}: {
  // `?from=<product id>` puts the page in Add-variation mode: the form opens
  // pre-filled as a copy of that listing and the saved product joins its
  // variation group (migration 051).
  searchParams: Promise<{ from?: string }>;
}) {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  const { from } = await searchParams;
  const [{ brands, categories }, taxonomy] = await Promise.all([getBrandAndCategoryOptions(), getCategoryTaxonomy()]);

  // Scoped to this seller, so an id belonging to someone else simply falls
  // through to the ordinary Add product flow rather than leaking a listing.
  const source = from ? await getVariationSource(auth.userId, from) : null;

  if (source) {
    if (source.slots_left <= 0) {
      return (
        <div className="space-y-5">
          <BackLink />
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Add variation</h1>
          <div className="bg-white border border-ink-200 rounded-xl p-6">
            <p className="font-semibold text-ink-900">This group is full.</p>
            <p className="text-sm text-ink-600 mt-1.5">
              A group holds {MAX_VARIANT_GROUP_SIZE} listings in total — the original plus{" "}
              {MAX_VARIANT_GROUP_SIZE - 1} variations. To add another one, remove a listing from the group first, or
              list it as a separate product.
            </p>
            <Link
              href="/seller/products"
              className="inline-flex items-center h-11 px-5 mt-4 rounded-md bg-orange-500 text-white font-semibold shadow-orange hover:bg-orange-600"
            >
              Back to products
            </Link>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-5">
        <BackLink />
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Add variation</h1>
          <p className="text-sm text-ink-600 mt-1">
            A separate listing for another version of{" "}
            <span className="font-semibold text-ink-900">{source.name}</span> — a different size, capacity, pack or
            finish.
          </p>
        </div>
        <ProductForm
          variationOf={source}
          brands={brands}
          categories={categories}
          taxonomy={taxonomy}
          submitLabel="Create variation"
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <h1 className="font-display font-extrabold text-3xl tracking-tight">Add product</h1>
      <NewProductFlow brands={brands} categories={categories} taxonomy={taxonomy} />
    </div>
  );
}

function BackLink() {
  return (
    <Link href="/seller/products" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-600 hover:text-orange-600">
      <ArrowLeft size={15} strokeWidth={2} />
      Products
    </Link>
  );
}
