import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthUserIdFromRequest, markOrderPaid, verifyRazorpaySignature } from "@/features/checkout/server";
import { notifyOrderPlaced } from "@/features/notifications/order-push";

// POST /api/payments/razorpay/verify
//   { order_id, razorpay_order_id, razorpay_payment_id, razorpay_signature }
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const internalOrderId = String(body?.order_id ?? "");
  const razorpayOrderId = String(body?.razorpay_order_id ?? "");
  const razorpayPaymentId = String(body?.razorpay_payment_id ?? "");
  const signature = String(body?.razorpay_signature ?? "");
  if (!internalOrderId || !razorpayOrderId || !razorpayPaymentId || !signature) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const { data: order } = await sb
    .from("orders")
    .select("id, user_id, razorpay_order_id, payment_status")
    .eq("id", internalOrderId)
    .maybeSingle();

  if (!order || order.user_id !== userId) {
    return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  }
  if (order.razorpay_order_id !== razorpayOrderId) {
    return NextResponse.json({ ok: false, reason: "order_mismatch" }, { status: 400 });
  }
  if (order.payment_status === "paid") {
    return NextResponse.json({ ok: true, already_paid: true });
  }

  const valid = verifyRazorpaySignature(razorpayOrderId, razorpayPaymentId, signature);
  if (!valid) {
    await sb.from("orders").update({ payment_status: "failed" }).eq("id", order.id);
    return NextResponse.json({ ok: false, reason: "signature_invalid" }, { status: 400 });
  }

  const paid = await markOrderPaid(order.id, razorpayPaymentId, razorpayOrderId);
  // The webhook may have got there first; only the call that moved it notifies.
  if (paid.transitioned) notifyOrderPlaced(order.id, "online");
  if (!paid.transitioned) {
    // Either the webhook already applied this payment, or the order was no
    // longer waiting for one (it expired while the customer was paying). The
    // second must not be shown as a placed order; the webhook refunds it.
    const { data: now } = await sb.from("orders").select("payment_status").eq("id", order.id).maybeSingle();
    if ((now as { payment_status: string } | null)?.payment_status !== "paid") {
      return NextResponse.json({ ok: false, reason: "order_expired" }, { status: 409 });
    }
  }
  return NextResponse.json({ ok: true });
}
