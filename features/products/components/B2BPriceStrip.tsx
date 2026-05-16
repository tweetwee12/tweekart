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

  const { data: tiers } = await sb
    .from("b2b_price_tiers")
    .select("min_qty, unit_price, label")
    .eq("product_id", productId)
    .eq("active", true)
    .order("unit_price", { ascending: true })
    .limit(1);

  const lowest = (tiers ?? [])[0] as { min_qty: number; unit_price: number; label: string } | undefined;
  if (!lowest) return null;

  const moq = product.b2b_moq ?? 1;

  return (
    <div className="bg-b2b-50 rounded-lg p-3.5 flex gap-3 items-center mb-4">
      <div className="w-10 h-10 bg-white rounded-md flex items-center justify-center text-b2b-500 shrink-0">
        <Building2 size={20} strokeWidth={1.75} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="font-bold text-sm">Buying for a business?</div>
        <div className="text-xs text-ink-600 mt-0.5">
          From <b className="text-b2b-500">{rupees(lowest.unit_price)}</b>/unit at {lowest.min_qty}+ · MOQ {moq}
        </div>
      </div>
      <Link
        href={`/b2b/products?slug=${encodeURIComponent(productSlug)}`}
        className="text-sm font-bold text-b2b-500 inline-flex items-center gap-1 px-3 h-9 border border-b2b-500 rounded-md hover:bg-white"
      >
        View B2B price
        <ArrowRight size={14} strokeWidth={1.75} />
      </Link>
    </div>
  );
}
