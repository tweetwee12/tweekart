import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { RETURN_WINDOW_DAYS } from "@/lib/policies";
import { isReturnPolicy } from "@/lib/return-policy";
import { COMPANY } from "@/lib/company";
import { trackingUrl } from "@/lib/shipment-tracking";
import { buildJourney, type ParcelJourney } from "@/lib/order-journey";
import { effectiveStatus, listConsignments } from "@/features/shipping/consignments";
import { listLiveShipments } from "@/features/shipping/booking";
import { getOrderTracking, type ParcelTracking } from "@/features/shipping/tracking";

/**
 * Slugs for products a customer can still open, keyed by product id.
 *
 * Order lines snapshot the product's name and price, not a link, so an order
 * page can't send the customer back to the full product detail — specs,
 * description, the rest of the photos — without this. Deliberately best-effort
 * and filtered to exactly what `getProductBySlug` will serve (approved +
 * visible + B2C): a listing the seller has since pulled yields no slug, and the
 * caller renders plain text rather than a link into a 404.
 */
export async function getViewableProductSlugs(productIds: string[]): Promise<Record<string, string>> {
  if (productIds.length === 0) return {};
  const sb = await supabaseServer();
  const { data } = await sb
    .from("products")
    .select("id, slug")
    .in("id", productIds)
    .eq("approval_status", "approved")
    .eq("visible", true)
    .eq("b2c_available", true);
  const map: Record<string, string> = {};
  for (const r of (data ?? []) as { id: string; slug: string }[]) map[r.id] = r.slug;
  return map;
}

// Best-effort HSN codes for a set of products, for the customer tax invoice.
// Order items don't snapshot HSN, so we read the current product rows; a missing
// product (deleted) just yields no code for that line.
export async function getHsnForProducts(productIds: string[]): Promise<Record<string, string | null>> {
  if (productIds.length === 0) return {};
  const sb = await supabaseServer();
  const { data } = await sb.from("products").select("id, hsn_code").in("id", productIds);
  const map: Record<string, string | null> = {};
  for (const r of (data ?? []) as { id: string; hsn_code: string | null }[]) {
    map[r.id] = r.hsn_code;
  }
  return map;
}

export type InvoiceLine = {
  product_id: string | null;
  name: string;
  brand: string | null;
  condition: "new" | "refurbished";
  unit_price: number;
  qty: number;
  line_total: number;
  hsn: string | null;
  // Which size/colour was billed. A tax invoice has to identify the goods, and
  // for apparel the size is part of that identity — "T-shirt, ₹499" describes
  // four different garments. Also what a customer checks a delivery against.
  variant_attributes: Record<string, string> | null;
};

// A seller and the lines they supplied on an order. Tweekart is a marketplace,
// so GST belongs to the seller — the customer invoice groups lines by seller and
// shows each seller's GSTIN (from their application). Lines with no seller (e.g.
// platform-direct) fall back to the COMPANY identity + optional platform GSTIN.
export type InvoiceSellerGroup = {
  sellerName: string;
  gstin: string | null;
  lines: InvoiceLine[];
};

// Caller must have already confirmed the order belongs to the requesting user
// (the invoice page does so via getUserOrderDetail before calling this).
export async function getInvoiceSellerGroups(orderId: string): Promise<InvoiceSellerGroup[]> {
  const sb = await supabaseServer();
  const { data: items } = await sb
    .from("order_items")
    .select("product_id, name, brand, condition, unit_price, qty, line_total, seller_id, variant_attributes")
    .eq("order_id", orderId);
  const rows = (items ?? []) as (Omit<InvoiceLine, "hsn"> & { seller_id: string | null })[];
  if (rows.length === 0) return [];

  const sellerIds = [...new Set(rows.map(r => r.seller_id).filter(Boolean))] as string[];
  const productIds = [...new Set(rows.map(r => r.product_id).filter(Boolean))] as string[];

  const nameById = new Map<string, string>();
  const gstinById = new Map<string, string | null>();
  if (sellerIds.length) {
    const [{ data: sellers }, { data: apps }] = await Promise.all([
      sb.from("sellers").select("user_id, business_name").in("user_id", sellerIds),
      sb.from("seller_applications").select("user_id, gst_number").in("user_id", sellerIds)
    ]);
    for (const s of (sellers ?? []) as { user_id: string; business_name: string }[]) nameById.set(s.user_id, s.business_name);
    for (const a of (apps ?? []) as { user_id: string; gst_number: string | null }[]) gstinById.set(a.user_id, a.gst_number);
  }
  const hsn = await getHsnForProducts(productIds);

  const groups = new Map<string, InvoiceSellerGroup>();
  for (const r of rows) {
    const key = r.seller_id ?? "__platform";
    if (!groups.has(key)) {
      groups.set(key, {
        sellerName: r.seller_id ? nameById.get(r.seller_id) ?? r.brand ?? "Seller" : COMPANY.legalName,
        gstin: r.seller_id ? gstinById.get(r.seller_id) ?? null : COMPANY.platformGstin,
        lines: []
      });
    }
    groups.get(key)!.lines.push({
      product_id: r.product_id,
      name: r.name,
      brand: r.brand,
      condition: r.condition,
      unit_price: r.unit_price,
      qty: r.qty,
      line_total: r.line_total,
      hsn: r.product_id ? hsn[r.product_id] ?? null : null,
      variant_attributes: r.variant_attributes ?? null
    });
  }
  return [...groups.values()];
}

export type UserOrderItem = {
  product_id: string | null;
  name: string;
  image: string | null;
  qty: number;
  line_total: number;
  variant_attributes: Record<string, string> | null;
};

export type UserOrder = {
  id: string;
  order_no: string;
  status: string;
  payment_status: string;
  total: number;
  placed_at: string | null;
  created_at: string;
  /** For the app's "Delivered on …" / "Arriving by …" lines. */
  delivered_at: string | null;
  estimated_delivery_at: string | null;
  items: UserOrderItem[];
  /** The newest courier update on any of its parcels ("Out for Delivery"), once one is booked. */
  latest_tracking: string | null;
};

export type UserOrderDetail = {
  id: string;
  order_no: string;
  status: string;
  payment_method: "razorpay" | "cod";
  payment_status: string;
  subtotal: number;
  discount: number;
  delivery_fee: number;
  tax: number;
  total: number;
  placed_at: string | null;
  delivered_at: string | null;
  estimated_delivery_at: string | null;
  created_at: string;
  address_snapshot: {
    name: string;
    phone: string;
    line1: string;
    line2: string | null;
    city: string;
    state: string;
    pincode: string;
  };
  items: Array<{
    product_id: string;
    name: string;
    brand: string | null;
    condition: "new" | "refurbished";
    image: string | null;
    unit_price: number;
    qty: number;
    line_total: number;
    variant_attributes: Record<string, string> | null;
    /** Set only while the listing is still open to customers — see getViewableProductSlugs. */
    slug: string | null;
  }>;
  /**
   * One per seller (migration 067): each ships separately, from its seller's
   * own address, with its own status, delivery charge and tracking.
   */
  parcels: UserOrderParcel[];
  // UI-actionable flags
  can_cancel: boolean;
  return_status: "eligible" | "window_closed" | "already_requested" | "not_delivered";
  return_deadline_iso: string | null;
  /** Every item is non-returnable: a return is only for damaged, defective or wrong items (093). */
  return_damage_only: boolean;
};

export type UserOrderParcel = {
  /** Ordered → Shipped → Out for delivery → Delivered with dates; null while unpaid. */
  journey: ParcelJourney | null;
  seller_name: string;
  status: string;
  delivery_fee: number;
  /** "seller" when the seller pays for this parcel's delivery. */
  fee_source: string;
  item_names: string[];
  courier_name: string | null;
  awb_code: string | null;
  tracking_url: string | null;
  tracking_status: string | null;
  etd: string | null;
  delivered_at: string | null;
  /** The courier booking and its full tracking history, once booked. */
  tracking: ParcelTracking | null;
};

export async function listUserOrders(userId: string, limit = 30): Promise<UserOrder[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("orders")
    .select(`
      id, order_no, status, payment_status, total, placed_at, created_at, delivered_at, estimated_delivery_at,
      items:order_items(product_id, name, image, qty, line_total, variant_attributes)
    `)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  const orders = (data ?? []) as unknown as Array<Omit<UserOrder, "latest_tracking">>;
  if (orders.length === 0) return [];

  // One line of tracking per order for the list; the full history is on the order page.
  const { data: bookings } = await sb
    .from("order_shipments")
    .select("order_id, tracking_status, tracking_updated_at")
    .in(
      "order_id",
      orders.map(o => o.id)
    )
    .neq("status", "cancelled")
    .not("tracking_status", "is", null)
    .order("tracking_updated_at", { ascending: false });
  const latest = new Map<string, string>();
  for (const b of (bookings ?? []) as Array<{ order_id: string; tracking_status: string }>) {
    if (!latest.has(b.order_id)) latest.set(b.order_id, b.tracking_status);
  }
  return orders.map(o => ({ ...o, latest_tracking: latest.get(o.id) ?? null }));
}

export async function countUserOrders(userId: string): Promise<number> {
  const sb = await supabaseServer();
  const { count } = await sb
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);
  return count ?? 0;
}

export async function getUserOrderDetail(
  userId: string,
  orderId: string
): Promise<UserOrderDetail | null> {
  const sb = await supabaseServer();
  const { data: row } = await sb
    .from("orders")
    .select("*")
    .eq("user_id", userId)
    .eq("id", orderId)
    .maybeSingle();
  if (!row) return null;

  // Ownership checked above. A parcel whose tracking has gone quiet is asked
  // about now, and that can move it (and so the order) on — read both after.
  const tracking = await getOrderTracking(orderId, { refresh: true });
  if (tracking.length > 0) {
    const { data: fresh } = await sb.from("orders").select("status, delivered_at").eq("id", orderId).maybeSingle();
    if (fresh) Object.assign(row, fresh);
  }

  const [{ data: items }, consignments, shipments] = await Promise.all([
    sb
      .from("order_items")
      .select("product_id, name, brand, condition, image, unit_price, qty, line_total, variant_attributes, seller_id")
      .eq("order_id", orderId),
    listConsignments(orderId),
    listLiveShipments(orderId)
  ]);
  const withSeller = (items ?? []) as Array<Omit<UserOrderDetail["items"][number], "slug"> & { seller_id: string | null }>;
  const itemRows = withSeller.map(({ seller_id: _seller, ...rest }) => rest);
  const parcels: UserOrderParcel[] = consignments.map(c => {
    const booking = shipments.find(s => s.seller_id === c.seller_id && s.status !== "creating");
    const status = effectiveStatus(row.status as string, c.status);
    const parcelTracking = tracking.find(t => t.seller_id === c.seller_id && t.tracking_id) ?? null;
    return {
      journey: buildJourney({
        status,
        placedAt: row.placed_at,
        deliveredAt: c.delivered_at,
        etd: parcelTracking?.etd ?? booking?.etd ?? null,
        promisedAt: row.estimated_delivery_at,
        events: parcelTracking?.events ?? []
      }),
      seller_name: c.seller_name,
      status,
      delivery_fee: c.delivery_fee,
      fee_source: c.fee_source,
      item_names: withSeller.filter(i => i.seller_id === c.seller_id).map(i => i.name),
      courier_name: booking?.courier_name ?? null,
      awb_code: booking?.awb_code ?? null,
      tracking_url: booking?.awb_code ? trackingUrl(booking.awb_code) : null,
      tracking_status: booking?.tracking_status ?? null,
      etd: booking?.etd ?? null,
      delivered_at: c.delivered_at,
      tracking: parcelTracking
    };
  });
  // Lets the page link each line back to the full product listing, where the
  // listing is still open. Snapshot fields stay the source of truth for what
  // was bought and what it cost.
  const slugById = await getViewableProductSlugs([...new Set(itemRows.map(i => i.product_id).filter(Boolean))]);

  // Return eligibility. A return is allowed only once per order in this build —
  // matches the admin reviewer UX which expects one request to decide.
  let return_status: UserOrderDetail["return_status"];
  let return_deadline_iso: string | null = null;
  const terms = await orderReturnTerms(orderId);
  if (row.status !== "delivered" || !row.delivered_at) {
    return_status = "not_delivered";
  } else {
    const deadline = new Date(row.delivered_at).getTime() + terms.windowDays * 86400 * 1000;
    return_deadline_iso = new Date(deadline).toISOString();
    if (Date.now() > deadline) {
      return_status = "window_closed";
    } else {
      const { data: existing } = await sb
        .from("returns")
        .select("id")
        .eq("order_id", orderId)
        .eq("user_id", userId)
        .limit(1);
      return_status = (existing && existing.length > 0) ? "already_requested" : "eligible";
    }
  }

  const can_cancel = row.status === "pending_payment" && row.payment_status === "pending";

  return {
    id: row.id,
    order_no: row.order_no,
    status: row.status,
    payment_method: row.payment_method,
    payment_status: row.payment_status,
    subtotal: row.subtotal,
    discount: row.discount,
    delivery_fee: row.delivery_fee,
    tax: row.tax,
    total: row.total,
    placed_at: row.placed_at,
    delivered_at: row.delivered_at,
    estimated_delivery_at: row.estimated_delivery_at,
    created_at: row.created_at,
    address_snapshot: row.address_snapshot,
    items: itemRows.map(it => ({ ...it, slug: slugById[it.product_id] ?? null })),
    parcels,
    can_cancel,
    return_status,
    return_deadline_iso,
    return_damage_only: terms.damageOnly
  };
}

// Atomic cancel via cancel_pending_order RPC — restores stock, clears expires_at.
export async function cancelPendingOrder(
  userId: string,
  orderId: string
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("cancel_pending_order", {
    p_order_id: orderId,
    p_user_id: userId
  });
  if (error) return { ok: false, reason: error.message };
  if (data !== true) return { ok: false, reason: "not_cancellable" };
  return { ok: true };
}

// Customer-initiated return request. Guarded by status + window + dedupe.
// The actual refund decision is made by admin via /admin/returns.
export async function requestReturn(
  userId: string,
  orderId: string,
  reason: string
): Promise<{ ok: true; return_id: string } | { ok: false; reason: string }> {
  const trimmed = reason.trim();
  if (trimmed.length < 10) return { ok: false, reason: "reason_too_short" };
  if (trimmed.length > 1000) return { ok: false, reason: "reason_too_long" };

  const sb = await supabaseServer();
  const { data: order } = await sb
    .from("orders")
    .select("id, user_id, status, delivered_at")
    .eq("id", orderId)
    .maybeSingle();
  if (!order || order.user_id !== userId) return { ok: false, reason: "not_found" };
  if (order.status !== "delivered" || !order.delivered_at) {
    return { ok: false, reason: "not_delivered" };
  }
  const { windowDays } = await orderReturnTerms(orderId);
  const deadline = new Date(order.delivered_at).getTime() + windowDays * 86400 * 1000;
  if (Date.now() > deadline) return { ok: false, reason: "window_closed" };

  const { data: existing } = await sb
    .from("returns")
    .select("id")
    .eq("order_id", orderId)
    .eq("user_id", userId)
    .limit(1);
  if (existing && existing.length > 0) return { ok: false, reason: "already_requested" };

  const { data: inserted, error } = await sb
    .from("returns")
    .insert({
      order_id: orderId,
      user_id: userId,
      reason: trimmed,
      status: "requested"
    })
    .select("id")
    .single();
  if (error || !inserted) return { ok: false, reason: error?.message ?? "insert_failed" };
  return { ok: true, return_id: inserted.id };
}

/**
 * An order's return terms, from its listings' own (migration 093). Returns are
 * requested per order, so the window is the longest one among its returnable
 * or replacement-only items. An order of only non-returnable items still gets
 * the platform window, but only for items that arrived damaged, defective or
 * wrong — which every listing's terms promise. Read from the listings as they
 * are now: order lines do not snapshot the terms.
 */
async function orderReturnTerms(orderId: string): Promise<{ windowDays: number; damageOnly: boolean }> {
  const sb = await supabaseServer();
  const { data: lines } = await sb.from("order_items").select("product_id").eq("order_id", orderId);
  const ids = [...new Set(((lines ?? []) as Array<{ product_id: string | null }>).map(l => l.product_id).filter(Boolean))] as string[];
  if (ids.length === 0) return { windowDays: RETURN_WINDOW_DAYS, damageOnly: false };
  const { data: products } = await sb.from("products").select("return_policy, return_window_days").in("id", ids);
  const rows = (products ?? []) as Array<{ return_policy: string | null; return_window_days: number | null }>;
  // A listing since deleted keeps the platform default.
  const windows = rows
    .filter(r => !isReturnPolicy(r.return_policy) || r.return_policy !== "non_returnable")
    .map(r => r.return_window_days ?? RETURN_WINDOW_DAYS);
  if (rows.length < ids.length) windows.push(RETURN_WINDOW_DAYS);
  if (windows.length === 0) return { windowDays: RETURN_WINDOW_DAYS, damageOnly: true };
  return { windowDays: Math.max(...windows), damageOnly: false };
}
