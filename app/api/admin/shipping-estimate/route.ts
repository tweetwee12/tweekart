import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { estimatePackageDelivery, readEstimateBody } from "@/features/shipping/estimate";
import { fallbackPickupPincode } from "@/lib/ekart";

// POST /api/admin/shipping-estimate?seller_id=…  { weight_kg, length_cm, width_cm, height_cm, price }
//
// The same estimate the seller's form shows, for an admin editing a listing:
// from that seller's pickup pincode, or the platform's own when there is none.
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });

  const sellerId = new URL(req.url).searchParams.get("seller_id");
  let pickup: string | null = null;
  if (sellerId) {
    const sb = await supabaseServer();
    const { data } = await sb.from("sellers").select("pickup_pincode").eq("user_id", sellerId).maybeSingle();
    pickup = (data as { pickup_pincode: string | null } | null)?.pickup_pincode ?? null;
  }
  const input = readEstimateBody(await req.json().catch(() => ({})));
  const result = await estimatePackageDelivery({ ...input, pickupPincode: pickup ?? fallbackPickupPincode() });
  return NextResponse.json(result, { status: result.ok ? 200 : 422, headers: { "Cache-Control": "no-store" } });
}
