import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { estimatePackageDelivery, readEstimateBody } from "@/features/shipping/estimate";
import { denyResponse } from "@/lib/api-guard";

// POST /api/seller/shipping-estimate  { weight_kg, length_cm, width_cm, height_cm, price }
//
// The product form's delivery-charge estimate, from THIS seller's pickup
// pincode (features/shipping/estimate.ts). Read-only: books nothing.
export async function POST(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);

  const sb = await supabaseServer();
  const { data } = await sb.from("sellers").select("pickup_pincode").eq("user_id", auth.userId).maybeSingle();
  const input = readEstimateBody(await req.json().catch(() => ({})));
  const result = await estimatePackageDelivery({
    ...input,
    pickupPincode: (data as { pickup_pincode: string | null } | null)?.pickup_pincode ?? null
  });
  return NextResponse.json(result, { status: result.ok ? 200 : 422, headers: { "Cache-Control": "no-store" } });
}
