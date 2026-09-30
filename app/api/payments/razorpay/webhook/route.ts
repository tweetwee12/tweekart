import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { notifyOrderPlaced, notifyPaymentFailed, notifyRefundCompleted } from "@/features/notifications/order-push";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { recoverUnappliedPayment } from "@/features/checkout/payment-recovery";
import { markRazorpayRefundProcessed } from "@/features/refunds/server";

// POST /api/payments/razorpay/webhook
// Razorpay POSTs payment events here. We verify the X-Razorpay-Signature header
// against HMAC-SHA256(rawBody, RAZORPAY_WEBHOOK_SECRET), then idempotently flip
// the matching order to paid. This is the safety net for users who close the
// tab before the client-side /verify call finishes.

export const runtime = "nodejs";

function timingSafeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

export async function POST(req: Request) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ ok: false, reason: "not_configured" }, { status: 500 });

  const signature = req.headers.get("x-razorpay-signature");
  if (!signature) return NextResponse.json({ ok: false, reason: "missing_signature" }, { status: 400 });

  const raw = await req.text();
  const expected = crypto.createHmac("sha256", secret).update(raw).digest("hex");
  if (!timingSafeEqualHex(expected, signature)) {
    return NextResponse.json({ ok: false, reason: "bad_signature" }, { status: 400 });
  }

  let event: {
    event?: string;
    payload?: {
      payment?: { entity?: { id?: string; order_id?: string; amount?: number; notes?: Record<string, string> } };
      order?: { entity?: { id?: string; notes?: Record<string, string> } };
      refund?: { entity?: { id?: string; payment_id?: string; amount?: number } };
    };
  };
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false, reason: "bad_json" }, { status: 400 });
  }

  // We only react to terminal "money received" events. order.paid fires when
  // the order's full amount has been captured; payment.captured fires per
  // captured payment. Either one is sufficient to mark the order paid.
  const kind = event.event ?? "";

  // Customer notifications only (the order itself is unchanged): a failed
  // attempt on an order still awaiting payment, and a refund that has
  // actually reached the customer. Matched by the ids stored on the order,
  // since payment notes do not carry our order id on these events.
  if (kind === "payment.failed") {
    const rzpOrderId = event.payload?.payment?.entity?.order_id;
    if (rzpOrderId) {
      const { data } = await supabaseAdmin()
        .from("orders")
        .select("id, payment_status")
        .eq("razorpay_order_id", rzpOrderId)
        .maybeSingle();
      const order = data as { id: string; payment_status: string } | null;
      if (order && order.payment_status !== "paid") notifyPaymentFailed(order.id);
    }
    return NextResponse.json({ ok: true });
  }
  if (kind === "refund.processed") {
    const refund = event.payload?.refund?.entity;
    if (refund?.id) await markRazorpayRefundProcessed(refund.id);
    if (refund?.payment_id && refund.id) {
      const { data } = await supabaseAdmin().from("orders").select("id").eq("razorpay_payment_id", refund.payment_id).maybeSingle();
      const order = data as { id: string } | null;
      if (order) notifyRefundCompleted(order.id, typeof refund.amount === "number" ? refund.amount / 100 : null, refund.id);
    }
    return NextResponse.json({ ok: true });
  }

  if (kind !== "payment.captured" && kind !== "order.paid") {
    return NextResponse.json({ ok: true, ignored: kind });
  }

  const payment = event.payload?.payment?.entity;
  const rzpOrderId = payment?.order_id ?? event.payload?.order?.entity?.id;
  const paymentId = payment?.id;
  const internalOrderId =
    payment?.notes?.internal_order_id ??
    event.payload?.order?.entity?.notes?.internal_order_id;

  if (!internalOrderId || !rzpOrderId || !paymentId) {
    return NextResponse.json({ ok: false, reason: "missing_fields" }, { status: 400 });
  }

  // Service-role client: webhooks have no user session.
  const sb = supabaseAdmin();
  const { data: transitioned, error } = await sb.rpc("mark_order_paid", {
    p_order_id: internalOrderId,
    p_razorpay_payment_id: paymentId,
    p_razorpay_order_id: rzpOrderId
  });
  if (error) {
    // 5xx so Razorpay retries.
    return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });
  }
  if (transitioned === true) notifyOrderPlaced(internalOrderId, "online");

  // Captured, but the order was no longer waiting for it (expired, cancelled,
  // or already paid by another payment): refund it rather than keep money for
  // an order that never happened. Only on payment.captured — order.paid is the
  // same money arriving as a second event.
  if (transitioned !== true && kind === "payment.captured") {
    const recovered = await recoverUnappliedPayment({
      orderId: internalOrderId,
      paymentId,
      razorpayOrderId: rzpOrderId,
      amountPaise: typeof payment?.amount === "number" ? payment.amount : null
    });
    // 5xx so Razorpay retries a refund that failed; the retry is idempotent.
    if (!recovered.ok) return NextResponse.json({ ok: false, reason: "refund_failed" }, { status: 500 });
    return NextResponse.json({ ok: true, transitioned: false, recovery: recovered.outcome });
  }
  return NextResponse.json({ ok: true, transitioned: transitioned === true });
}
