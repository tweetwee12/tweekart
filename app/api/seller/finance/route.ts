import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { denyResponse } from "@/lib/api-guard";
import { getSellerTaxFlags, getWallet, listSellerParcels, listSellerStatement } from "@/features/finance/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

// GET /api/seller/finance — the seller's wallet (available, pending, on hold,
// paid, adjustments), every parcel's frozen breakdown, their ledger statement
// and payouts (migration 083).
export async function GET() {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);
  const [wallet, parcels, statement, flags, { data: payouts }] = await Promise.all([
    getWallet(auth.userId),
    listSellerParcels(auth.userId),
    listSellerStatement(auth.userId),
    getSellerTaxFlags(auth.userId),
    supabaseAdmin()
      .from("payouts")
      .select("id, net, status, utr, paid_at, created_at")
      .eq("seller_id", auth.userId)
      .order("created_at", { ascending: false })
      .limit(50)
  ]);
  return NextResponse.json({ ok: true, wallet, parcels, statement, flags, payouts: payouts ?? [] }, { headers: { "Cache-Control": "no-store" } });
}
