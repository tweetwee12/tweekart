import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthUserId, attachRazorpayOrderId } from "@/features/checkout/server";
import { createRazorpayOrder } from "@/lib/razorpay";

// POST /api/payments/razorpay/create-order { order_id }
// Reads the locked total from the DB order — never trust a client-supplied amount.
export async function POST(req: Request) {
  const userId = await getAuthUserId();
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const orderId = String(body?.order_id ?? "");
  if (!orderId) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });

  const sb = await supabaseServer();
  const { data: order } = await sb
    .from("orders")
    .select("id, order_no, total, payment_method, payment_status, user_id")
    .eq("id", orderId)
    .maybeSingle();

  if (!order || order.user_id !== userId) {
    return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  }
  if (order.payment_method !== "razorpay") {
    return NextResponse.json({ ok: false, reason: "wrong_method" }, { status: 400 });
  }
  if (order.payment_status === "paid") {
    return NextResponse.json({ ok: false, reason: "already_paid" }, { status: 409 });
  }

  const rzp = await createRazorpayOrder({
    amount: order.total * 100, // paise
    receipt: order.order_no,
    notes: { internal_order_id: order.id, user_id: userId }
  });

  await attachRazorpayOrderId(order.id, rzp.id);

  return NextResponse.json({
    ok: true,
    key_id: process.env.RAZORPAY_KEY_ID,
    rzp_order_id: rzp.id,
    amount: rzp.amount,
    currency: rzp.currency,
    order_no: order.order_no
  });
}
