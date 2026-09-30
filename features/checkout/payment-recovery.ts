import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { refundPayment } from "@/lib/razorpay";
import { notifyRefund } from "@/features/notifications/order-push";
import { recordRefund } from "@/features/refunds/server";

/**
 * A captured payment that `mark_order_paid` did not apply.
 *
 * That happens when the money lands after the order stopped waiting for it:
 * the unpaid order expired (cancel-expired-orders released its stock) or was
 * cancelled, or it was already paid by a different payment (the customer paid
 * twice). Before this, such a payment was simply ignored — the customer was
 * charged for an order that never happened, and nothing flagged it.
 *
 * Reviving the order is not safe (its stock may be gone), so the payment is
 * refunded in full. An expired order is then marked `refunded` with that
 * payment's id, so the customer's and the admin's order pages say what
 * happened; a second payment on an order that is paid leaves the order alone.
 *
 * Idempotent: the same payment arriving again (Razorpay retries, or
 * payment.captured and order.paid both firing) is recognised and not refunded
 * twice, and Razorpay itself refuses a second full refund.
 */
export async function recoverUnappliedPayment(opts: {
  orderId: string;
  paymentId: string;
  razorpayOrderId: string;
  amountPaise: number | null;
}): Promise<{ ok: true; outcome: "applied" | "refunded" | "already_refunded" | "unknown_order" } | { ok: false; message: string }> {
  const sb = supabaseAdmin();
  const { data, error } = await sb
    .from("orders")
    .select("id, order_no, status, payment_status, razorpay_order_id, razorpay_payment_id, total")
    .eq("id", opts.orderId)
    .maybeSingle();
  if (error) return { ok: false, message: error.message };
  const order = data as {
    id: string;
    order_no: string;
    status: string;
    payment_status: string;
    razorpay_order_id: string | null;
    razorpay_payment_id: string | null;
    total: number;
  } | null;

  // Never refund against an order we cannot tie to this Razorpay order: the
  // signature proves Razorpay sent the event, not that the notes are ours.
  if (!order || order.razorpay_order_id !== opts.razorpayOrderId) {
    console.error("payment_recovery_unknown_order", opts);
    return { ok: true, outcome: "unknown_order" };
  }
  if (order.razorpay_payment_id === opts.paymentId) {
    if (order.payment_status === "paid") return { ok: true, outcome: "applied" };
    if (order.payment_status === "refunded") return { ok: true, outcome: "already_refunded" };
  }

  const refund = await refundPayment(opts.paymentId, {
    notes: { reason: "order_not_placed", order_no: order.order_no, order_status: order.status }
  });
  if (!refund.ok) {
    console.error("payment_recovery_refund_failed", { ...opts, message: refund.message });
    return { ok: false, message: refund.message };
  }

  const expired = order.payment_status !== "paid";
  if (expired) {
    await sb
      .from("orders")
      .update({ payment_status: "refunded", razorpay_payment_id: opts.paymentId })
      .eq("id", order.id)
      .neq("payment_status", "paid");
  }
  console.info("payment_recovery_refunded", {
    ...opts,
    order_no: order.order_no,
    case: expired ? "order_not_placed" : "duplicate_payment",
    refund_id: refund.refundId,
    already: refund.already
  });
  if (!refund.already) {
    await recordRefund({
      order_id: order.id,
      cause: expired ? "late_payment" : "duplicate_payment",
      amount: opts.amountPaise != null ? opts.amountPaise / 100 : order.total,
      method: "razorpay",
      razorpay_payment_id: opts.paymentId,
      razorpay_refund_id: refund.refundId
    });
  }
  if (!refund.already) notifyRefund(order.id, opts.amountPaise != null ? opts.amountPaise / 100 : expired ? order.total : null);
  return { ok: true, outcome: refund.already ? "already_refunded" : "refunded" };
}
