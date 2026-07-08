import "server-only";
import Link from "next/link";
import { Building2, ArrowRight } from "lucide-react";
import { supabaseServer } from "@/lib/supabase/server";
import { rupees } from "@/lib/format";

// Renders nothing when the product isn't offered on B2B or has no active tier.
// Lowest unit price + MOQ come from b2b_price_tiers, not a fudged percentage
// of the B2C price (the old hardcoded strip was misleading).
export async function B2BPriceStrip({ productId, productSlug }: { productId: string; productSlug: string }) {
  const sb = await supabaseServer();
  const { data: product } = await sb
    .from("products")
    .select("b2b_available, b2b_moq")
    .eq("id", productId)
    .maybeSingle();

  if (!product || product.b2b_available === false) return null;

  const { data: tiersData } = await sb
    .from("b2b_price_tiers")
    .select("min_qty, max_qty, unit_price, label")
    .eq("product_id", productId)
    .eq("active", true)
    .order("min_qty", { ascending: true });

  const tiers = (tiersData ?? []) as { min_qty: number; max_qty: number | null; unit_price: number; label: string }[];
  if (tiers.length === 0) return null;

  const moq = product.b2b_moq ?? 1;
  // Savings on each band are measured against the dearest (small-qty) band.
  const dearest = tiers.reduce((a, b) => (b.unit_price > a.unit_price ? b : a));
  const range = (t: (typeof tiers)[number]) => (t.max_qty == null ? `${t.min_qty}+` : `${t.min_qty}–${t.max_qty}`);

  return (
    <div className="bg-b2b-50 rounded-lg p-3.5 mb-4">
      <div className="flex gap-3 items-center">
        <div className="w-10 h-10 bg-white rounded-md flex items-center justify-center text-b2b-500 shrink-0">
          <Building2 size={20} strokeWidth={1.75} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-bold text-sm">Buying for a business?</div>
          <div className="text-xs text-ink-600 mt-0.5">Wholesale price drops with volume · MOQ {moq}</div>
        </div>
        <Link
          href={`/b2b/products?slug=${encodeURIComponent(productSlug)}`}
          className="text-sm font-bold text-b2b-500 inline-flex items-center gap-1 px-3 h-9 border border-b2b-500 rounded-md hover:bg-white shrink-0"
        >
          View B2B price
          <ArrowRight size={14} strokeWidth={1.75} />
        </Link>
      </div>

      <div className="mt-3 flex gap-2">
        {tiers.map(t => {
          const pct = Math.round((1 - t.unit_price / dearest.unit_price) * 100);
          return (
            <div key={t.label + t.min_qty} className="flex-1 bg-white rounded-md px-2.5 py-2 text-center">
              <div className="text-[11px] text-ink-500 font-semibold">{range(t)} units</div>
              <div className="font-display font-bold text-b2b-500 text-sm mt-0.5" style={{ fontVariantNumeric: "tabular-nums" }}>
                {rupees(t.unit_price)}
              </div>
              {pct > 0 ? (
                <div className="text-[10px] text-danger-700 font-bold mt-0.5">−{pct}%</div>
              ) : (
                <div className="text-[10px] text-ink-400 font-semibold mt-0.5">list</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
