import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { RETURN_WINDOW_DAYS } from "@/lib/policies";
import { refundPayment } from "@/lib/razorpay";
import { recordRefund, listOrderRefunds, refundedSoFar, type OrderRefund } from "@/features/refunds/server";
import { notifyRefund } from "@/features/notifications/order-push";
import { isReturnPolicy } from "@/lib/return-policy";
import { isReturnReasonCode, isSellerFault, RETURN_PHOTO_MAX, RETURN_REASON_LABEL, RETURN_REASONS, UPI_RE } from "@/lib/return-reasons";
import { COMPANY } from "@/lib/company";
import { getLineHsn, getParcelDocuments, getSellerIdentities, identityFromSnapshot } from "@/features/orders/documents";
import { stateCodeFromGstin } from "@/lib/gst-state-codes";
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

export type InvoiceLine = {
  product_id: string | null;
  name: string;
  brand: string | null;
  condition: "new" | "refurbished";
  unit_price: number;
  qty: number;
  line_total: number;
  hsn: string | null;
  /**
   * The GST rate frozen on the line when it was ordered (migration 103). Null
   * for lines from before it — read those as the platform rate (lineGstPct).
   */
  gst_rate_pct: number | null;
  // Which size/colour was billed. A tax invoice has to identify the goods, and
  // for apparel the size is part of that identity — "T-shirt, ₹499" describes
  // four different garments. Also what a customer checks a delivery against.
  variant_attributes: Record<string, string> | null;
};

// A seller and the lines they supplied on an order. Tweekart is a marketplace,
// so GST belongs to the seller — the customer invoice groups lines by seller and
// shows each seller's GSTIN. Lines with no seller (e.g. platform-direct) fall
// back to the COMPANY identity + optional platform GSTIN.
export type InvoiceSellerGroup = {
  sellerId: string | null;
  sellerName: string;
  /** Rule 46(a): the supplier's address. */
  address: string | null;
  /** Two-digit GST state the seller supplies from — decides CGST+SGST vs IGST. */
  stateCode: string | null;
  /**
   * This seller's own invoice / bill of supply number and date (migration
   * 106), taken when they accept the parcel. Null until then.
   */
  invoiceNo: string | null;
  invoiceDate: string | null;
  /** The parcel's own status: a cancelled parcel's number is a cancelled invoice. */
  parcelStatus: string | null;
  gstin: string | null;
  /**
   * May this seller charge GST on the sale? False for a seller with no GSTIN
   * and for a composition taxpayer: both issue a BILL OF SUPPLY, with no GST
   * on it (migration 102). Their lines are left out of the GST summary.
   */
  chargesGst: boolean;
  composition: boolean;
  /** GST portal enrolment number of a seller with no GSTIN. */
  enrolmentId: string | null;
  lines: InvoiceLine[];
};

// Caller must have already confirmed the order belongs to the requesting user
// (the invoice page does so via getUserOrderDetail before calling this).
export async function getInvoiceSellerGroups(orderId: string): Promise<InvoiceSellerGroup[]> {
  const sb = await supabaseServer();
  const { data: items } = await sb
    .from("order_items")
    .select("id, product_id, name, brand, condition, unit_price, qty, line_total, seller_id, variant_attributes")
    .eq("order_id", orderId);
  const rows = (items ?? []) as (Omit<InvoiceLine, "hsn" | "gst_rate_pct"> & { id: string; seller_id: string | null })[];
  if (rows.length === 0) return [];

  // Each line's frozen GST rate (103). A separate read, so invoices still render
  // on a database without the column — every line then reads as 18%.
  const rateById = new Map<string, number | null>();
  const { data: rates, error: ratesErr } = await sb.from("order_items").select("id, gst_rate_pct").eq("order_id", orderId);
  if (!ratesErr) {
    for (const r of (rates ?? []) as { id: string; gst_rate_pct: number | string | null }[]) {
      rateById.set(r.id, r.gst_rate_pct === null ? null : Number(r.gst_rate_pct));
    }
  }

  const sellerIds = [...new Set(rows.map(r => r.seller_id).filter(Boolean))] as string[];

  // Name, address, GSTIN and composition status: frozen on the parcel when its
  // invoice number was taken (107); before that, the live seller record first,
  // else the approved application — the same rule as seller_gstin() and
  // checkout. The HSN is the one frozen on the line when it was ordered (106).
  const [identities, parcels, hsn] = await Promise.all([
    getSellerIdentities(sellerIds),
    getParcelDocuments(orderId),
    getLineHsn(rows)
  ]);

  const groups = new Map<string, InvoiceSellerGroup>();
  for (const r of rows) {
    const key = r.seller_id ?? "__platform";
    if (!groups.has(key)) {
      const parcel = r.seller_id ? parcels.get(r.seller_id) : undefined;
      const who = r.seller_id
        ? parcel?.supplier
          ? identityFromSnapshot(r.seller_id, parcel.supplier)
          : identities.get(r.seller_id)
        : undefined;
      const gstin = r.seller_id ? who?.gstin ?? null : COMPANY.platformGstin;
      const composition = !!who?.composition;
      groups.set(key, {
        sellerId: r.seller_id,
        sellerName: r.seller_id ? who?.name ?? r.brand ?? "Seller" : COMPANY.legalName,
        address: r.seller_id ? who?.address ?? null : null,
        stateCode: r.seller_id ? who?.state_code ?? null : stateCodeFromGstin(COMPANY.platformGstin),
        invoiceNo: parcel?.invoice_no ?? null,
        invoiceDate: parcel?.invoice_date ?? null,
        parcelStatus: parcel?.status ?? null,
        gstin,
        chargesGst: !!gstin && !composition,
        composition,
        enrolmentId: r.seller_id && !gstin ? who?.enrolment_id ?? null : null,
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
      hsn: hsn.get(r.id) ?? null,
      gst_rate_pct: rateById.get(r.id) ?? null,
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
    /** The customer's GSTIN for a GST invoice, when they gave one at checkout (lib/gst/buyer-gstin.ts). */
    gstin?: string;
    business_name?: string;
  };
  items: Array<{
    /** order_items.id — what a partial return names (094). */
    id: string;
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
  /** Money sent back on this order, newest first (094). */
  refunds: OrderRefund[];
  /** The customer's latest return request, with the reviewer's note (a rejection's reason). */
  return_request: {
    status: string;
    reviewer_note: string | null;
    reason_code: string | null;
    resolution: string | null;
    created_at: string;
  } | null;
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
  /** The seller cancelled this parcel themselves (117). */
  cancelled_by_seller: boolean;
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
      .select("id, product_id, name, brand, condition, image, unit_price, qty, line_total, variant_attributes, seller_id")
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
      tracking: parcelTracking,
      cancelled_by_seller: status === "cancelled" && c.cancelled_by === "seller"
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

  // Unpaid online orders, and (094) placed orders not yet booked with the
  // courier — the same rule customer_cancel_order enforces.
  const can_cancel =
    (row.status === "pending_payment" && row.payment_status === "pending") ||
    ((row.status === "placed" || row.status === "confirmed") && shipments.length === 0);
  const [refunds, { data: lastReturn }] = await Promise.all([
    listOrderRefunds(orderId),
    sb
      .from("returns")
      .select("status, reviewer_note, reason_code, resolution, created_at")
      .eq("order_id", orderId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
  ]);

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
    refunds,
    return_request: (lastReturn as UserOrderDetail["return_request"]) ?? null,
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

/**
 * A customer cancelling an order that has been placed but not yet booked
 * with the courier (migration 094). Stock goes back (to the variant where
 * there is one) and the parcels follow the order to cancelled. A prepaid
 * order is refunded in full through Razorpay; the refund is recorded either
 * way, so a failed refund is visible to support rather than lost.
 */
export async function cancelPlacedOrder(
  userId: string,
  orderId: string
): Promise<{ ok: true; refunded: number | null } | { ok: false; reason: string }> {
  const sb = await supabaseServer();
  const { data: before } = await sb
    .from("orders")
    .select("payment_method, payment_status, razorpay_payment_id, total")
    .eq("id", orderId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!before) return { ok: false, reason: "not_found" };

  const { data, error } = await sb.rpc("customer_cancel_order", { p_order_id: orderId, p_user_id: userId });
  if (error) return { ok: false, reason: error.message };
  if (data !== "ok") return { ok: false, reason: String(data) };

  const o = before as { payment_method: string; payment_status: string; razorpay_payment_id: string | null; total: number };
  if (o.payment_method !== "razorpay" || o.payment_status !== "paid" || !o.razorpay_payment_id) {
    return { ok: true, refunded: null };
  }
  // What is left to refund: a seller may already have cancelled their parcel
  // and refunded it (117). Asked for by amount, so Razorpay never refunds more.
  const left = Math.max(0, Math.round((Number(o.total) - (await refundedSoFar(orderId))) * 100) / 100);
  if (left <= 0) {
    await sb.from("orders").update({ payment_status: "refunded" }).eq("id", orderId);
    return { ok: true, refunded: null };
  }
  const refund = await refundPayment(o.razorpay_payment_id, {
    amountPaise: Math.round(left * 100),
    notes: { reason: "customer_cancelled", order_id: orderId }
  });
  await recordRefund({
    order_id: orderId,
    user_id: userId,
    cause: "cancellation",
    amount: left,
    method: "razorpay",
    status: refund.ok ? "initiated" : "failed",
    razorpay_payment_id: o.razorpay_payment_id,
    razorpay_refund_id: refund.ok ? refund.refundId : null,
    failure_reason: refund.ok ? null : refund.message
  });
  if (refund.ok) {
    await sb.from("orders").update({ payment_status: "refunded" }).eq("id", orderId);
    notifyRefund(orderId, left);
  } else {
    console.error("cancel_refund_failed", { orderId, message: refund.message });
  }
  return { ok: true, refunded: left };
}

// Customer-initiated return request. Guarded by status + window + dedupe.
// The actual refund decision is made by admin via /admin/returns.
export type ReturnRequestInput = {
  reason: string;
  /** 094 — all optional so the installed app's { order_id, reason } still works. */
  reason_code?: string | null;
  resolution?: string | null;
  item_ids?: string[] | null;
  photos?: string[] | null;
  refund_upi?: string | null;
};

export async function requestReturn(
  userId: string,
  orderId: string,
  input: string | ReturnRequestInput
): Promise<{ ok: true; return_id: string } | { ok: false; reason: string }> {
  const req: ReturnRequestInput = typeof input === "string" ? { reason: input } : input;
  const trimmed = (req.reason ?? "").trim();
  const code = req.reason_code && isReturnReasonCode(req.reason_code) ? req.reason_code : null;
  if (req.reason_code && !code) return { ok: false, reason: "invalid_reason" };
  // With a reason picked, the description is optional unless it is "other";
  // the old free-text-only request still needs its 10 characters.
  if ((!code || code === "other") && trimmed.length < 10) return { ok: false, reason: "reason_too_short" };
  if (trimmed.length > 1000) return { ok: false, reason: "reason_too_long" };

  const sb = await supabaseServer();
  const { data: order } = await sb
    .from("orders")
    .select("id, user_id, status, delivered_at, payment_method")
    .eq("id", orderId)
    .maybeSingle();
  if (!order || order.user_id !== userId) return { ok: false, reason: "not_found" };
  if (order.status !== "delivered" || !order.delivered_at) {
    return { ok: false, reason: "not_delivered" };
  }
  const { windowDays, damageOnly } = await orderReturnTerms(orderId);
  const deadline = new Date(order.delivered_at).getTime() + windowDays * 86400 * 1000;
  if (Date.now() > deadline) return { ok: false, reason: "window_closed" };
  // Non-returnable items still come back when the seller got it wrong.
  if (damageOnly && code && !isSellerFault(code)) return { ok: false, reason: "not_returnable_reason" };

  // Items: null = the whole order, as before. Otherwise every id must be a
  // line of THIS order — the request cannot name someone else's line.
  let itemIds: string[] | null = null;
  if (Array.isArray(req.item_ids)) {
    const wanted = [...new Set(req.item_ids.map(String))];
    if (wanted.length === 0) return { ok: false, reason: "no_items" };
    const { data: lines } = await sb.from("order_items").select("id").eq("order_id", orderId);
    const own = new Set(((lines ?? []) as Array<{ id: string }>).map(l => l.id));
    if (wanted.some(id => !own.has(id))) return { ok: false, reason: "invalid_items" };
    itemIds = wanted.length === own.size ? null : wanted;
  }

  // Photos: keys issued by /api/returns/upload-url for this customer and order.
  const prefix = `return-photos/${userId}/${orderId}/`;
  const photos = (Array.isArray(req.photos) ? req.photos : []).map(String);
  if (photos.length > RETURN_PHOTO_MAX) return { ok: false, reason: "too_many_photos" };
  if (photos.some(k => !k.startsWith(prefix) || k.includes(".."))) return { ok: false, reason: "invalid_photos" };
  if (code && RETURN_REASONS.find(r => r.code === code)?.needsPhotos && photos.length === 0) {
    return { ok: false, reason: "photos_required" };
  }

  const resolution = req.resolution === "replacement" ? "replacement" : req.resolution === "refund" ? "refund" : null;
  // Cash on delivery has nothing to reverse: a money refund needs a UPI ID.
  const upi = (req.refund_upi ?? "").trim();
  if (order.payment_method === "cod" && resolution === "refund") {
    if (!UPI_RE.test(upi)) return { ok: false, reason: "upi_required" };
  }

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
      reason: trimmed || (code ? RETURN_REASON_LABEL[code] : ""),
      status: "requested",
      reason_code: code,
      resolution,
      item_ids: itemIds,
      photos,
      refund_upi: order.payment_method === "cod" && upi ? upi : null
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
