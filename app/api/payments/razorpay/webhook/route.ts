import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { notifyOrderPlaced } from "@/features/notifications/order-push";
import { supabaseAdmin } from "@/lib/supabase/admin";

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
      payment?: { entity?: { id?: string; order_id?: string; notes?: Record<string, string> } };
      order?: { entity?: { id?: string; notes?: Record<string, string> } };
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
  return NextResponse.json({ ok: true, transitioned: transitioned === true });
}
