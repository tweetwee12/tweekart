import { requireSeller } from "@/features/seller/auth";
import { listSellerB2BPricing } from "@/features/seller/server";
import { TierEditor } from "@/features/seller/components/TierEditor";
import { rupees } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function SellerPricingPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  const products = await listSellerB2BPricing(auth.userId);

  return (
    <div className="space-y-5">
      <h1 className="font-display font-extrabold text-3xl tracking-tight">B2B pricing</h1>
      <p className="text-sm text-ink-600">
        Set quantity-based wholesale prices for your B2B listings. Buyers pay the tier matching their order quantity;
        a quantity that falls outside every tier can&apos;t be ordered, so keep the bands continuous.
      </p>

      {products.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center">
          <p className="font-display font-bold text-lg">No B2B products yet.</p>
          <p className="text-sm text-ink-500 mt-1">
            Mark a product as B2B when adding or editing it to set wholesale pricing here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {products.map(p => (
            <section key={p.id} className="bg-white border border-ink-200 rounded-xl p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
                <h2 className="font-display font-extrabold text-lg">{p.name}</h2>
                <div className="text-[12px] text-ink-500">
                  Retail <span className="font-semibold text-ink-700">{rupees(p.retail_price)}</span> · MOQ{" "}
                  <span className="font-semibold text-ink-700">{p.moq}</span>
                </div>
              </div>
              <TierEditor product={p} suspended={auth.suspended} />
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
