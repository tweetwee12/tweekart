import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { maxReturnRefund, returnGoodsValue } from "@/lib/returns/refund-limit";

/**
 * The most a return may refund, from the database: its goods after the coupon
 * (lib/returns/refund-limit.ts), and what is left of the order after every
 * other refund — money already sent (the refunds table, failed ones aside) and
 * other returns approved or received but not yet paid. A return refunded
 * before the refunds table existed (094) is not in it, so the limit is looser
 * for such an order, never tighter.
 */
export type ReturnRefundLimit = { goods: number; alreadyRefunded: number; max: number };

export async function returnRefundLimit(ret: { id: string; order_id: string; item_ids: string[] | null }): Promise<ReturnRefundLimit | null> {
  const sb = supabaseAdmin();
  const [{ data: order }, { data: lines }, { data: refunds }, { data: others }] = await Promise.all([
    sb.from("orders").select("subtotal, discount, total").eq("id", ret.order_id).maybeSingle(),
    sb.from("order_items").select("id, line_total").eq("order_id", ret.order_id),
    sb.from("refunds").select("amount, status").eq("order_id", ret.order_id),
    sb.from("returns").select("id, status, refund_amount").eq("order_id", ret.order_id).neq("id", ret.id)
  ]);
  const o = order as { subtotal: number; discount: number; total: number } | null;
  if (!o) return null;
  const goods = returnGoodsValue((lines ?? []) as Array<{ id: string; line_total: number }>, ret.item_ids, Number(o.subtotal), Number(o.discount));
  const sent = ((refunds ?? []) as Array<{ amount: number; status: string }>)
    .filter(r => r.status !== "failed")
    .reduce((s, r) => s + Number(r.amount), 0);
  const promised = ((others ?? []) as Array<{ status: string; refund_amount: number | null }>)
    .filter(r => r.status === "approved" || r.status === "received")
    .reduce((s, r) => s + Number(r.refund_amount ?? 0), 0);
  const alreadyRefunded = sent + promised;
  return { goods, alreadyRefunded, max: maxReturnRefund({ goods, orderTotal: Number(o.total), alreadyRefunded }) };
}
