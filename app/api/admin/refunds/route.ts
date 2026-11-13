import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { notifyRefund } from "@/features/notifications/order-push";
import { markOrderRefundedIfFull, recordRefund, refundedSoFar } from "@/features/refunds/server";

// POST /api/admin/refunds  { order_id, reason, amount? }
// Triggers a Razorpay refund for a prepaid B2C order. Partial refunds are supported
// via the `amount` field (whole paise); omit to refund what is left of the order.
// The amount must be a positive whole number of paise and no more than the
// order total less everything already refunded — a non-number used to reach
// Razorpay as null (a full refund). The order shows "refunded" only once its
// refunds cover all of it, so a second partial refund is still possible.
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const orderId = String(body?.order_id ?? "");
  const reason = String(body?.reason ?? "").trim();
  const amountOverride = body?.amount != null && body?.amount !== "" ? Number(body.amount) : null;
  if (amountOverride !== null && (!Number.isInteger(amountOverride) || amountOverride <= 0)) {
    return NextResponse.json({ ok: false, reason: "invalid_amount", message: "amount is whole paise, above 0" }, { status: 400 });
  }
  if (!orderId || !reason) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const { data: order } = await sb
    .from("orders")
    .select("id, total, payment_method, payment_status, razorpay_payment_id")
    .eq("id", orderId)
    .maybeSingle();
  if (!order) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  if (order.payment_method !== "razorpay" || order.payment_status !== "paid" || !order.razorpay_payment_id) {
    return NextResponse.json({ ok: false, reason: "not_refundable" }, { status: 409 });
  }

  const leftPaise = Math.max(0, Math.round((Number(order.total) - (await refundedSoFar(orderId))) * 100));
  if (leftPaise <= 0) return NextResponse.json({ ok: false, reason: "already_refunded" }, { status: 409 });
  const amountPaise = amountOverride ?? leftPaise;
  if (amountPaise > leftPaise) {
    return NextResponse.json(
      { ok: false, reason: "refund_exceeds_order", max_paise: leftPaise, message: `At most ${leftPaise} paise is left to refund on this order.` },
      { status: 400 }
    );
  }
  const rzpId = process.env.RAZORPAY_KEY_ID;
  const rzpSecret = process.env.RAZORPAY_KEY_SECRET;
  if (!rzpId || !rzpSecret) {
    return NextResponse.json({ ok: false, reason: "razorpay_not_configured" }, { status: 500 });
  }

  const refundRes = await fetch(`https://api.razorpay.com/v1/payments/${order.razorpay_payment_id}/refund`, {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(`${rzpId}:${rzpSecret}`).toString("base64"),
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ amount: amountPaise, notes: { reason, actor: auth.userId } })
  });
  if (!refundRes.ok) {
    const text = await refundRes.text();
    return NextResponse.json({ ok: false, reason: "razorpay_failed", details: text }, { status: 502 });
  }
  const refund = await refundRes.json();

  await recordRefund({
    order_id: orderId,
    cause: "admin",
    amount: amountPaise / 100,
    method: "razorpay",
    razorpay_payment_id: order.razorpay_payment_id,
    razorpay_refund_id: refund.id ?? null
  });
  await markOrderRefundedIfFull(orderId);
  notifyRefund(orderId, amountPaise / 100);
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "refund",
    entity_id: orderId,
    action: "refund_initiated",
    payload: { amount_paise: amountPaise, razorpay_refund_id: refund.id, reason }
  });
  return NextResponse.json({ ok: true, refund });
}
