import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { RETURN_WINDOW_DAYS } from "@/lib/policies";
import { COMPANY } from "@/lib/company";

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
    .select("product_id, name, brand, condition, unit_price, qty, line_total, seller_id")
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
      hsn: r.product_id ? hsn[r.product_id] ?? null : null
    });
  }
  return [...groups.values()];
}

export type UserOrderItem = {
  name: string;
  image: string | null;
  qty: number;
  line_total: number;
};

export type UserOrder = {
  id: string;
  order_no: string;
  status: string;
  payment_status: string;
  total: number;
  placed_at: string | null;
  created_at: string;
  items: UserOrderItem[];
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
  }>;
  // UI-actionable flags
  can_cancel: boolean;
  return_status: "eligible" | "window_closed" | "already_requested" | "not_delivered";
  return_deadline_iso: string | null;
};

export async function listUserOrders(userId: string, limit = 30): Promise<UserOrder[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("orders")
    .select(`
      id, order_no, status, payment_status, total, placed_at, created_at,
      items:order_items(name, image, qty, line_total)
    `)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as unknown as UserOrder[];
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

  const { data: items } = await sb
    .from("order_items")
    .select("product_id, name, brand, condition, image, unit_price, qty, line_total, variant_attributes")
    .eq("order_id", orderId);

  // Return eligibility. A return is allowed only once per order in this build —
  // matches the admin reviewer UX which expects one request to decide.
  let return_status: UserOrderDetail["return_status"];
  let return_deadline_iso: string | null = null;
  if (row.status !== "delivered" || !row.delivered_at) {
    return_status = "not_delivered";
  } else {
    const deadline = new Date(row.delivered_at).getTime() + RETURN_WINDOW_DAYS * 86400 * 1000;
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
    items: (items ?? []) as UserOrderDetail["items"],
    can_cancel,
    return_status,
    return_deadline_iso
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
  const deadline = new Date(order.delivered_at).getTime() + RETURN_WINDOW_DAYS * 86400 * 1000;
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
