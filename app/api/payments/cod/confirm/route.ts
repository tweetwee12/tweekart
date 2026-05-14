import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { confirmCodOrder, getAuthUserId, revalidateForCheckout } from "@/features/checkout/server";

// POST /api/payments/cod/confirm { order_id }
// Re-checks COD eligibility server-side, then marks the order as placed.
export async function POST(req: Request) {
  const userId = await getAuthUserId();
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const orderId = String(body?.order_id ?? "");
  if (!orderId) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });

  const sb = await supabaseServer();
  const { data: order } = await sb
    .from("orders")
    .select("id, user_id, payment_method, status")
    .eq("id", orderId)
    .maybeSingle();

  if (!order || order.user_id !== userId) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  if (order.payment_method !== "cod") return NextResponse.json({ ok: false, reason: "wrong_method" }, { status: 400 });

  // Final eligibility check — guards against the user backgrounding the page
  // and the cart becoming COD-ineligible between order creation and confirm.
  const reval = await revalidateForCheckout();
  if (!reval.cod_eligible) {
    return NextResponse.json({ ok: false, reason: "cod_ineligible", cod_reason: reval.cod_reason }, { status: 409 });
  }

  await confirmCodOrder(order.id);
  return NextResponse.json({ ok: true });
}
