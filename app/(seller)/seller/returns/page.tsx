import { requireSeller } from "@/features/seller/auth";
import { listSellerReturns } from "@/features/seller/server";
import { ReturnsTable } from "@/features/seller/components/ReturnsTable";

export const dynamic = "force-dynamic";

export default async function SellerReturnsPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  const items = await listSellerReturns(auth.userId);
  return (
    <div className="space-y-5">
      <h1 className="font-display font-extrabold text-3xl tracking-tight">Returns</h1>
      <p className="text-sm text-ink-600">
        Returns buyers raised on orders containing your products. Refund decisions are made by Tweekart — the refund
        shown is for the whole order, which may include other sellers&apos; items.
      </p>
      <ReturnsTable items={items} />
    </div>
  );
}
