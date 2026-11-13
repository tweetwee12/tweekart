import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

// Refund tracking (migration 094). Every path that sends money back — a
// customer's cancellation, an approved return, a late or duplicate payment,
// an admin's manual refund — records a row here, so the customer's order page
// and the admin see one history: amount, method, status, reference, dates.

export type RefundCause = "cancellation" | "return" | "late_payment" | "duplicate_payment" | "admin";
export type RefundMethod = "razorpay" | "upi" | "bank";
export type RefundStatus = "initiated" | "processed" | "failed" | "awaiting_details";

export type OrderRefund = {
  id: string;
  cause: RefundCause;
  amount: number;
  method: RefundMethod;
  status: RefundStatus;
  reference: string | null;
  failure_reason: string | null;
  created_at: string;
  processed_at: string | null;
  expected_by: string | null;
};

/** Card and UPI refunds via Razorpay usually land within 5–7 working days. */
const RAZORPAY_EXPECTED_DAYS = 7;

function addDays(days: number): string {
  const d = new Date(Date.now() + days * 86400 * 1000);
  return d.toISOString().slice(0, 10);
}

/** Best effort: a failed log write never changes what happened to the money. */
export async function recordRefund(r: {
  order_id: string;
  user_id?: string | null;
  return_id?: string | null;
  cause: RefundCause;
  amount: number;
  method: RefundMethod;
  status?: RefundStatus;
  razorpay_payment_id?: string | null;
  razorpay_refund_id?: string | null;
  reference?: string | null;
  failure_reason?: string | null;
}): Promise<void> {
  const status = r.status ?? "initiated";
  const sb = supabaseAdmin();
  // The account overview lists refunds by customer; paths that only know the
  // order (a late payment, an admin refund) get it from the order.
  let userId = r.user_id ?? null;
  if (!userId) {
    const { data } = await sb.from("orders").select("user_id").eq("id", r.order_id).maybeSingle();
    userId = (data as { user_id: string } | null)?.user_id ?? null;
  }
  const { error } = await sb
    .from("refunds")
    .insert({
      order_id: r.order_id,
      user_id: userId,
      return_id: r.return_id ?? null,
      cause: r.cause,
      amount: Math.max(0, Math.round(r.amount)),
      method: r.method,
      status,
      razorpay_payment_id: r.razorpay_payment_id ?? null,
      razorpay_refund_id: r.razorpay_refund_id ?? null,
      reference: r.reference ?? null,
      failure_reason: r.failure_reason ?? null,
      processed_at: status === "processed" ? new Date().toISOString() : null,
      expected_by: status === "initiated" && r.method === "razorpay" ? addDays(RAZORPAY_EXPECTED_DAYS) : null
    });
  if (error) console.error("refund_record_failed", { order_id: r.order_id, error: error.message });
}

/** Razorpay's refund.processed webhook: the money has reached the customer. */
export async function markRazorpayRefundProcessed(razorpayRefundId: string): Promise<void> {
  const { error } = await supabaseAdmin()
    .from("refunds")
    .update({ status: "processed", processed_at: new Date().toISOString() })
    .eq("razorpay_refund_id", razorpayRefundId)
    .neq("status", "processed");
  if (error) console.error("refund_mark_processed_failed", { razorpayRefundId, error: error.message });
}

/** An order's refunds, newest first. The caller has already checked ownership. */
export async function listOrderRefunds(orderId: string): Promise<OrderRefund[]> {
  const { data, error } = await supabaseAdmin()
    .from("refunds")
    .select("id, cause, amount, method, status, reference, razorpay_refund_id, failure_reason, created_at, processed_at, expected_by")
    .eq("order_id", orderId)
    .order("created_at", { ascending: false });
  // Before migration 094 the table does not exist: that is "no refunds".
  if (error) return [];
  return (data as Array<OrderRefund & { razorpay_refund_id: string | null }>).map(({ razorpay_refund_id, ...r }) => ({
    ...r,
    reference: r.reference ?? razorpay_refund_id
  }));
}

/**
 * Mark an order "refunded" only once its refunds (failed ones aside) cover the
 * whole order total. A partial refund — one returned item, part of an order —
 * leaves the payment status as it was: the customer still paid for, and kept,
 * the rest. (payment_status has no "partially refunded" value; reports derive
 * that from the refunds table.) Every path that refunds used to set
 * "refunded" outright, so one returned item marked the whole order refunded
 * and blocked any further admin refund on it.
 */
export async function markOrderRefundedIfFull(orderId: string): Promise<boolean> {
  const sb = supabaseAdmin();
  const [{ data: order }, { data: refunds }] = await Promise.all([
    sb.from("orders").select("total").eq("id", orderId).maybeSingle(),
    sb.from("refunds").select("amount, status").eq("order_id", orderId)
  ]);
  const total = Number((order as { total: number } | null)?.total ?? 0);
  const refunded = ((refunds ?? []) as Array<{ amount: number; status: string }>)
    .filter(r => r.status !== "failed")
    .reduce((t, r) => t + Number(r.amount), 0);
  if (total <= 0 || refunded < total) return false;
  await sb.from("orders").update({ payment_status: "refunded" }).eq("id", orderId);
  return true;
}

/** Rupees already refunded (or on their way) on an order, failed refunds aside. */
export async function refundedSoFar(orderId: string): Promise<number> {
  const { data } = await supabaseAdmin().from("refunds").select("amount, status").eq("order_id", orderId);
  return ((data ?? []) as Array<{ amount: number; status: string }>)
    .filter(r => r.status !== "failed")
    .reduce((t, r) => t + Number(r.amount), 0);
}
