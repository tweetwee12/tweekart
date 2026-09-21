import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { normalizeIndianPhone } from "@/lib/phone";
import { normalizeOrderNo } from "@/lib/track-order";
import { effectiveStatus, listConsignments } from "@/features/shipping/consignments";
import { getOrderTracking, type ParcelTracking } from "@/features/shipping/tracking";

/**
 * Tracking for someone who is not signed in (/track-order): the order number
 * plus the phone number the order is being delivered to.
 *
 * Both must match. What comes back is only what tracking needs — status,
 * item names, courier timeline — never the address, name, email or payment
 * details, so a lucky guess learns little. A mismatch and a missing order
 * look the same to the caller.
 */

export type PublicTrackedOrder = {
  order_no: string;
  status: string;
  placed_at: string | null;
  parcels: Array<{
    seller_name: string;
    status: string;
    item_names: string[];
    tracking: ParcelTracking | null;
  }>;
};

export async function lookupOrderTracking(orderNoRaw: string, phoneRaw: string): Promise<PublicTrackedOrder | null> {
  const orderNo = normalizeOrderNo(orderNoRaw);
  const phone = normalizeIndianPhone(phoneRaw);
  if (!orderNo || !phone) return null;

  const sb = supabaseAdmin();
  const { data } = await sb
    .from("orders")
    .select("id, order_no, status, placed_at, address_snapshot")
    .eq("order_no", orderNo)
    .maybeSingle();
  const order = data as {
    id: string;
    order_no: string;
    status: string;
    placed_at: string | null;
    address_snapshot: { phone?: string | null } | null;
  } | null;
  if (!order || normalizeIndianPhone(order.address_snapshot?.phone ?? null) !== phone) return null;

  // Refreshing can move a parcel (and the order) on, so read status after.
  const tracking = await getOrderTracking(order.id, { refresh: true });
  const [{ data: fresh }, consignments, { data: items }] = await Promise.all([
    sb.from("orders").select("status").eq("id", order.id).maybeSingle(),
    listConsignments(order.id),
    sb.from("order_items").select("name, seller_id").eq("order_id", order.id)
  ]);
  const status = (fresh as { status: string } | null)?.status ?? order.status;
  const lines = (items ?? []) as Array<{ name: string; seller_id: string | null }>;

  return {
    order_no: order.order_no,
    status,
    placed_at: order.placed_at,
    parcels: consignments.map(c => ({
      seller_name: c.seller_name,
      status: effectiveStatus(status, c.status),
      item_names: lines.filter(l => l.seller_id === c.seller_id).map(l => l.name),
      tracking: tracking.find(t => t.seller_id === c.seller_id && t.tracking_id) ?? null
    }))
  };
}
