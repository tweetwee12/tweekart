import Link from "next/link";
import { ArrowLeft, PackageCheck } from "lucide-react";
import { requireSeller } from "@/features/seller/auth";
import { listProductsMissingPackage } from "@/features/seller/server";
import { PackageQuickRow } from "@/features/seller/components/PackageQuickRow";
import { PackageSizeBanner } from "@/features/seller/components/PackageSizeBanner";

export const dynamic = "force-dynamic";

// Every listing still missing its box size and weight, each fixable in place.
// Saving here changes only the package (no re-review), so live listings stay live.
export default async function SellerPackageSizesPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  const products = await listProductsMissingPackage(auth.userId);

  return (
    <div className="space-y-5">
      <Link href="/seller/products" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-600 hover:text-ink-800">
        <ArrowLeft size={16} strokeWidth={1.75} /> Back to products
      </Link>
      <div>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Add package sizes</h1>
        <p className="text-sm text-ink-600 mt-1 max-w-[680px]">
          For each product, pick the box you ship it in and enter the packed weight. Customers then pay the real Ekart
          rate for delivery, and you can book the pickup. Saving here does not send the product back for review — it
          stays live.
        </p>
      </div>

      {products.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center">
          <PackageCheck size={28} strokeWidth={1.75} className="mx-auto text-success-700" />
          <p className="font-display font-bold text-lg mt-2">Every product has its package size.</p>
          <p className="text-sm text-ink-500 mt-1">Delivery is charged at the real courier rate on all of them.</p>
        </div>
      ) : (
        <>
          <PackageSizeBanner count={products.length} showLink={false} />
          <ul className="space-y-3">
            {products.map(p => (
              <PackageQuickRow key={p.id} product={p} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
