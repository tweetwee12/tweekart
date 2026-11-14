import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { refundPayment } from "@/lib/razorpay";
import { parcelMoney } from "@/features/shipping/consignments";
import { markOrderRefundedIfFull, recordRefund, refundedSoFar } from "@/features/refunds/server";
import { notifyParcelStatus, notifyRefund } from "@/features/notifications/order-push";
import { writeAuditLog } from "@/features/admin/audit";

/**
 * A seller cancelling their own part of an order (migration 117).
 *
 * The database half — the checks, the stock back, the parcel and (when it
 * was the last one) the order cancelled — is seller_cancel_consignment(), in
 * one transaction. This adds what SQL cannot: the customer's refund for that
 * parcel through Razorpay when they paid online, the push, and the audit
 * entry. A cash-on-delivery order was never paid, so nothing is refunded: the
 * courier simply collects less, or nothing.
 *
 * The refund is what the customer paid for this parcel (`collectable`: its
 * items after their share of the coupon, plus its delivery charge), never
 * more than is left to refund; when the whole order ends up cancelled, it is
 * everything left. A refund Razorpay refuses is recorded as failed, so support
 * sees it — the cancellation itself stands.
 */

export const SELLER_CANCEL_REASONS = {
  out_of_stock: "Out of stock",
  cannot_ship_in_time: "Can't ship it in time",
  price_error: "Wrong price on the listing",
  damaged: "Item damaged or defective",
  other: "Other"
} as const;
export type SellerCancelReason = keyof typeof SELLER_CANCEL_REASONS;

export function isSellerCancelReason(v: unknown): v is SellerCancelReason {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(SELLER_CANCEL_REASONS, v);
}

export type SellerCancelResult =
  | { ok: true; refunded: number | null; refund_failed?: string; order_cancelled: boolean }
  | { ok: false; reason: "not_found" | "not_cancellable" | "courier_booked" | "reason_required" | "failed" };

export async function sellerCancelParcel(
  sellerId: string,
  orderId: string,
  reasonCode: SellerCancelReason,
  note: string | null
): Promise<SellerCancelResult> {
  const sb = supabaseAdmin();
  const { data: before } = await sb
    .from("orders")
    .select("payment_method, payment_status, razorpay_payment_id, total")
    .eq("id", orderId)
    .maybeSingle();
  if (!before) return { ok: false, reason: "not_found" };
  const money = (await parcelMoney([orderId], sellerId)).get(orderId) ?? null;

  const reason = SELLER_CANCEL_REASONS[reasonCode] + (note ? `: ${note}` : "");
  const { data, error } = await sb.rpc("seller_cancel_consignment", {
    p_order_id: orderId,
    p_seller_id: sellerId,
    p_reason: reason
  });
  if (error) {
    console.error("[seller-cancel] seller_cancel_consignment failed:", error.message);
    return { ok: false, reason: "failed" };
  }
  if (data !== "ok") return { ok: false, reason: data as Exclude<SellerCancelResult, { ok: true }>["reason"] };

  const { data: after } = await sb.from("orders").select("status").eq("id", orderId).maybeSingle();
  const orderCancelled = (after as { status: string } | null)?.status === "cancelled";
  notifyParcelStatus(orderId, sellerId, "cancelled");

  let refunded: number | null = null;
  let refundFailed: string | undefined;
  const o = before as { payment_method: string; payment_status: string; razorpay_payment_id: string | null; total: number };
  if (o.payment_method === "razorpay" && o.payment_status === "paid" && o.razorpay_payment_id) {
    // In paise: Razorpay takes whole paise, and totals can carry them.
    const leftPaise = Math.max(0, Math.round((Number(o.total) - (await refundedSoFar(orderId))) * 100));
    const sharePaise = Math.max(0, Math.round((money?.collectable ?? 0) * 100));
    const amountPaise = orderCancelled ? leftPaise : Math.min(sharePaise, leftPaise);
    const amount = amountPaise / 100;
    // Never 0: refundPayment drops a zero amount, and Razorpay would refund in full.
    if (amountPaise > 0) {
      const r = await refundPayment(o.razorpay_payment_id, {
        amountPaise,
        notes: { reason: "seller_cancelled", order_id: orderId, seller_id: sellerId }
      });
      await recordRefund({
        order_id: orderId,
        cause: "cancellation",
        amount,
        method: "razorpay",
        status: r.ok ? "initiated" : "failed",
        razorpay_payment_id: o.razorpay_payment_id,
        razorpay_refund_id: r.ok ? r.refundId : null,
        failure_reason: r.ok ? null : r.message
      });
      if (r.ok) {
        refunded = amount;
        await markOrderRefundedIfFull(orderId);
        notifyRefund(orderId, amount);
      } else {
        refundFailed = r.message;
        console.error("[seller-cancel] refund failed", { orderId, sellerId, message: r.message });
      }
    }
  }

  await writeAuditLog({
    actor_user_id: sellerId,
    entity_type: "order",
    entity_id: orderId,
    action: "seller_cancel",
    payload: {
      seller_id: sellerId,
      reason_code: reasonCode,
      reason,
      refunded,
      ...(refundFailed ? { refund_failed: refundFailed } : {}),
      order_cancelled: orderCancelled
    }
  });

  return { ok: true, refunded, order_cancelled: orderCancelled, ...(refundFailed ? { refund_failed: refundFailed } : {}) };
}
