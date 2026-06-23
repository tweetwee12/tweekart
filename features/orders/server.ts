import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { RETURN_WINDOW_DAYS } from "@/lib/policies";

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
    .select("product_id, name, brand, condition, image, unit_price, qty, line_total")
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
