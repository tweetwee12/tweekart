import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { splitOrderMoney, type ConsignmentMoney } from "@/lib/shipment-booking";
import { isEkartConfigured } from "@/lib/ekart";
import { notifyParcelStatus } from "@/features/notifications/order-push";

/**
 * One order, one parcel per seller (migration 067).
 *
 * Each (order, seller) pair has its own fulfilment status. orders.status is a
 * roll-up the database maintains — the least advanced live parcel — so a seller
 * only ever moves their own parcel, and the order follows. Payment and
 * cancellation still belong to the order itself: while it is awaiting payment,
 * cancelled or rejected, that is what every parcel shows.
 *
 * Service-role client: callers have already passed a guard.
 */

export type FulfilmentStatus = "placed" | "confirmed" | "packed" | "shipped" | "delivered" | "cancelled";

export const FULFILMENT_STEPS = ["placed", "confirmed", "packed", "shipped", "delivered"] as const;

/** Order statuses that override every parcel's own status. */
const ORDER_LEVEL = new Set(["pending_payment", "cancelled", "rejected"]);

/** What a parcel shows, given its order's status. */
export function effectiveStatus<T extends string>(orderStatus: T, fulfilmentStatus: string | null | undefined): T {
  if (ORDER_LEVEL.has(orderStatus) || !fulfilmentStatus) return orderStatus;
  return fulfilmentStatus as T;
}

/**
 * The step a seller may take by hand from each parcel status.
 *
 * With Ekart connected the courier drives the parcel, not the seller: they
 * accept the order, "Ready to ship" books Ekart (which marks it packed, with
 * a tracking id and label), and shipped/delivered arrive from Ekart's tracking.
 * A seller cannot claim "shipped" for a parcel no courier has scanned.
 */
const COURIER_MANAGED_TRANSITIONS: Record<FulfilmentStatus, FulfilmentStatus[]> = {
  placed: ["confirmed"],
  confirmed: [],
  packed: [],
  shipped: [],
  delivered: [],
  cancelled: []
};

/** Without a courier connection (local development) the steps stay manual. */
const MANUAL_TRANSITIONS: Record<FulfilmentStatus, FulfilmentStatus[]> = {
  placed: ["confirmed"],
  confirmed: ["packed"],
  packed: ["shipped"],
  shipped: [], // delivered comes from the courier (tracking) or an admin
  delivered: [],
  cancelled: []
};

export function sellerTransitions(): Record<FulfilmentStatus, FulfilmentStatus[]> {
  return isEkartConfigured() ? COURIER_MANAGED_TRANSITIONS : MANUAL_TRANSITIONS;
}

export type Consignment = {
  order_id: string;
  seller_id: string;
  status: FulfilmentStatus;
  delivery_fee: number;
  courier_quote: number | null;
  fee_source: "courier" | "flat" | "seller" | "coupon" | "legacy";
  seller_pays_shipping: boolean;
  seller_shipping_charge: number;
  shipped_at: string | null;
  delivered_at: string | null;
};

const COLUMNS =
  "order_id, seller_id, status, delivery_fee, courier_quote, fee_source, seller_pays_shipping, seller_shipping_charge, shipped_at, delivered_at";

export async function getConsignment(orderId: string, sellerId: string): Promise<Consignment | null> {
  const { data } = await supabaseAdmin()
    .from("order_consignments")
    .select(COLUMNS)
    .eq("order_id", orderId)
    .eq("seller_id", sellerId)
    .maybeSingle();
  return (data as Consignment | null) ?? null;
}

/** Who cancelled a parcel on its own, and why (117). */
export type ParcelCancellation = {
  cancelled_by: "seller" | "customer" | "admin" | "system" | null;
  cancel_reason: string | null;
  cancelled_at: string | null;
};

/**
 * Each parcel's cancellation stamp, by seller. Read on its own, and an error
 * reads as none, so the parcel lists never depend on 117's columns.
 */
export async function parcelCancellations(orderId: string): Promise<Map<string, ParcelCancellation>> {
  const { data, error } = await supabaseAdmin()
    .from("order_consignments")
    .select("seller_id, cancelled_by, cancel_reason, cancelled_at")
    .eq("order_id", orderId)
    .not("cancelled_at", "is", null);
  if (error) return new Map();
  return new Map(((data ?? []) as Array<ParcelCancellation & { seller_id: string }>).map(({ seller_id, ...c }) => [seller_id, c]));
}

export async function listConsignments(
  orderId: string
): Promise<Array<Consignment & Partial<ParcelCancellation> & { seller_name: string }>> {
  const sb = supabaseAdmin();
  const { data } = await sb.from("order_consignments").select(COLUMNS).eq("order_id", orderId).order("seller_id");
  const rows = (data ?? []) as Consignment[];
  if (rows.length === 0) return [];
  const [{ data: sellers }, cancels] = await Promise.all([
    sb
      .from("sellers")
      .select("user_id, business_name")
      .in("user_id", rows.map(r => r.seller_id)),
    parcelCancellations(orderId)
  ]);
  const names = new Map(((sellers ?? []) as Array<{ user_id: string; business_name: string }>).map(s => [s.user_id, s.business_name]));
  return rows.map(r => ({ ...r, ...cancels.get(r.seller_id), seller_name: names.get(r.seller_id) ?? "Seller" }));
}

/**
 * What one seller's parcel is worth on each of the given orders: its items, its
 * share of the order discount, its own delivery charge, and so what the courier
 * collects. The shipping label and the courier booking both use this, so the
 * amount printed on the box is the amount Ekart collects.
 */
export async function parcelMoney(orderIds: string[], sellerId: string): Promise<Map<string, ConsignmentMoney>> {
  const out = new Map<string, ConsignmentMoney>();
  if (orderIds.length === 0) return out;
  const sb = supabaseAdmin();
  const [{ data: orders }, { data: items }, { data: parcels }] = await Promise.all([
    sb.from("orders").select("id, discount").in("id", orderIds),
    sb.from("order_items").select("order_id, seller_id, line_total").in("order_id", orderIds),
    sb.from("order_consignments").select("order_id, seller_id, delivery_fee").in("order_id", orderIds)
  ]);

  const feeOf = new Map(
    ((parcels ?? []) as Array<{ order_id: string; seller_id: string; delivery_fee: number }>).map(p => [
      `${p.order_id}|${p.seller_id}`,
      p.delivery_fee
    ])
  );
  const totals = new Map<string, Map<string, number>>();
  for (const it of (items ?? []) as Array<{ order_id: string; seller_id: string | null; line_total: number }>) {
    const bySeller = totals.get(it.order_id) ?? new Map<string, number>();
    const key = it.seller_id ?? "unattributed";
    bySeller.set(key, (bySeller.get(key) ?? 0) + it.line_total);
    totals.set(it.order_id, bySeller);
  }

  for (const o of (orders ?? []) as Array<{ id: string; discount: number }>) {
    const bySeller = totals.get(o.id);
    if (!bySeller?.has(sellerId)) continue;
    const sellers = [...bySeller.keys()].sort();
    const split = splitOrderMoney(
      o.discount ?? 0,
      sellers.map(s => ({ items_total: bySeller.get(s)!, delivery_fee: feeOf.get(`${o.id}|${s}`) ?? 0 }))
    );
    out.set(o.id, split[sellers.indexOf(sellerId)]);
  }
  return out;
}

export type TransitionResult ={ ok: true } | { ok: false; reason: "not_your_order" | "not_found" | "transition_blocked" };

/** A seller moving their own parcel one step on. */
export async function transitionConsignment(
  sellerId: string,
  orderId: string,
  next: FulfilmentStatus
): Promise<TransitionResult> {
  const sb = supabaseAdmin();
  const [parcel, { data: order }] = await Promise.all([
    getConsignment(orderId, sellerId),
    sb.from("orders").select("status").eq("id", orderId).maybeSingle()
  ]);
  if (!order) return { ok: false, reason: "not_found" };
  if (!parcel) return { ok: false, reason: "not_your_order" };
  // An unpaid, cancelled or rejected order has nothing to fulfil.
  if (ORDER_LEVEL.has((order as { status: string }).status)) return { ok: false, reason: "transition_blocked" };
  if (!sellerTransitions()[parcel.status]?.includes(next)) return { ok: false, reason: "transition_blocked" };

  // Conditional on the status just read, so two clicks cannot skip a step.
  const { data: moved } = await sb
    .from("order_consignments")
    .update({ status: next })
    .eq("order_id", orderId)
    .eq("seller_id", sellerId)
    .eq("status", parcel.status)
    .select("status")
    .maybeSingle();
  if (!moved) return { ok: false, reason: "transition_blocked" };
  notifyParcelStatus(orderId, sellerId, next);
  return { ok: true };
}
