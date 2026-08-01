import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthEmailMap } from "./_auth-users";

const ALLOWED_ORDER_STATUSES = [
  "placed",
  "confirmed",
  "packed",
  "shipped",
  "delivered",
  "cancelled"
] as const;
export type AdminOrderStatus = (typeof ALLOWED_ORDER_STATUSES)[number];

export function isAllowedOrderStatus(s: string): s is AdminOrderStatus {
  return (ALLOWED_ORDER_STATUSES as readonly string[]).includes(s);
}

// ----------- Orders ------------------------------------------------------

export async function listAdminOrders(opts: { status?: string; type?: "b2c" | "b2b" | "all"; q?: string }) {
  const sb = await supabaseServer();
  const type = opts.type ?? "all";

  const b2cPromise = type === "b2b" ? Promise.resolve({ data: [] as Array<Record<string, unknown>> }) :
    sb
      .from("orders")
      .select("id, order_no, status, payment_status, payment_method, total, placed_at, created_at, user_id")
      .order("created_at", { ascending: false })
      .limit(60)
      .then(async res => {
        let rows = res.data ?? [];
        if (opts.status) rows = rows.filter((r) => r.status === opts.status);
        return { data: rows.map(r => ({ ...r, order_type: "b2c" as const })) };
      });

  const b2bPromise = type === "b2c" ? Promise.resolve({ data: [] as Array<Record<string, unknown>> }) :
    sb
      .from("b2b_orders")
      .select("id, order_no, status, total, submitted_at, created_at, user_id")
      .order("created_at", { ascending: false })
      .limit(60)
      .then(async res => {
        let rows = res.data ?? [];
        if (opts.status) rows = rows.filter((r) => r.status === opts.status);
        return { data: rows.map(r => ({ ...r, order_type: "b2b" as const, placed_at: r.submitted_at, payment_status: null, payment_method: "bank_transfer" })) };
      });

  const [b2c, b2b] = await Promise.all([b2cPromise, b2bPromise]);
  const merged = [...(b2c.data ?? []), ...(b2b.data ?? [])].sort((a, b) =>
    String(b.created_at).localeCompare(String(a.created_at))
  );
  if (opts.q) {
    const term = opts.q.toLowerCase();
    return merged.filter(r => String(r.order_no ?? "").toLowerCase().includes(term));
  }
  return merged;
}

// ----------- Order detail -------------------------------------------------

export type AdminOrderAddress = {
  name: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  pincode: string;
};

export type AdminOrderDetailItem = {
  id: string;
  product_id: string | null;
  name: string;
  brand: string | null;
  condition: string;
  image: string | null;
  qty: number;
  unit_price: number;
  line_total: number;
  seller_id: string | null;
  seller_name: string | null;
};

export type AdminOrderDetail = {
  id: string;
  order_no: string;
  order_type: "b2c" | "b2b";
  status: string;
  payment_status: string | null;
  payment_method: string;
  subtotal: number;
  discount: number;
  delivery_fee: number;
  tax: number;
  total: number;
  placed_at: string | null;
  created_at: string;
  address_snapshot: AdminOrderAddress;
  customer_email: string | null;
  items: AdminOrderDetailItem[];
};

// business_name for a set of seller user_ids — looked up once per detail call
// rather than per line item (orders commonly carry several lines from the
// same seller).
async function getSellerNameMap(sellerIds: string[]): Promise<Map<string, string>> {
  if (sellerIds.length === 0) return new Map();
  const sb = await supabaseServer();
  const { data } = await sb.from("sellers").select("user_id, business_name").in("user_id", sellerIds);
  return new Map((data ?? []).map(s => [s.user_id as string, s.business_name as string]));
}

export async function getAdminOrderDetail(id: string, type: "b2c" | "b2b"): Promise<AdminOrderDetail | null> {
  const sb = await supabaseServer();
  const emailById = await getAuthEmailMap();

  if (type === "b2c") {
    const { data: order } = await sb
      .from("orders")
      .select(
        "id, order_no, status, payment_status, payment_method, subtotal, discount, delivery_fee, tax, total, placed_at, created_at, user_id, address_snapshot"
      )
      .eq("id", id)
      .maybeSingle();
    if (!order) return null;

    const { data: items } = await sb
      .from("order_items")
      .select("id, product_id, name, brand, condition, image, qty, unit_price, line_total, seller_id")
      .eq("order_id", id);

    const rows = (items ?? []) as Array<Omit<AdminOrderDetailItem, "seller_name">>;
    const sellerIds = Array.from(new Set(rows.map(r => r.seller_id).filter(Boolean) as string[]));
    const sellerNameById = await getSellerNameMap(sellerIds);

    return {
      id: order.id,
      order_no: order.order_no,
      order_type: "b2c",
      status: order.status,
      payment_status: order.payment_status,
      payment_method: order.payment_method,
      subtotal: order.subtotal,
      discount: order.discount,
      delivery_fee: order.delivery_fee,
      tax: order.tax,
      total: order.total,
      placed_at: order.placed_at,
      created_at: order.created_at,
      address_snapshot: order.address_snapshot as AdminOrderAddress,
      customer_email: emailById.get(order.user_id as string) ?? null,
      items: rows.map(r => ({ ...r, seller_name: r.seller_id ? sellerNameById.get(r.seller_id) ?? null : null }))
    };
  }

  const { data: order } = await sb
    .from("b2b_orders")
    .select("id, order_no, status, subtotal, delivery_fee, tax, total, submitted_at, created_at, user_id, address_snapshot")
    .eq("id", id)
    .maybeSingle();
  if (!order) return null;

  const { data: items } = await sb
    .from("b2b_order_items")
    .select("id, product_id, name, brand, condition, image, qty, unit_price, line_total")
    .eq("order_id", id);

  // b2b_order_items carries no seller_id — resolve it via each line's product.
  const rows = (items ?? []) as Array<Omit<AdminOrderDetailItem, "seller_id" | "seller_name">>;
  const productIds = Array.from(new Set(rows.map(r => r.product_id).filter(Boolean) as string[]));
  const { data: products } =
    productIds.length > 0
      ? await sb.from("products").select("id, seller_id").in("id", productIds)
      : { data: [] as Array<{ id: string; seller_id: string | null }> };
  const sellerIdByProduct = new Map((products ?? []).map(p => [p.id as string, p.seller_id as string | null]));

  const sellerIds = Array.from(new Set(Array.from(sellerIdByProduct.values()).filter(Boolean) as string[]));
  const sellerNameById = await getSellerNameMap(sellerIds);

  return {
    id: order.id,
    order_no: order.order_no,
    order_type: "b2b",
    status: order.status,
    payment_status: null,
    payment_method: "bank_transfer",
    subtotal: order.subtotal,
    discount: 0,
    delivery_fee: order.delivery_fee,
    tax: order.tax,
    total: order.total,
    placed_at: order.submitted_at,
    created_at: order.created_at,
    address_snapshot: order.address_snapshot as AdminOrderAddress,
    customer_email: emailById.get(order.user_id as string) ?? null,
    items: rows.map(r => {
      const sellerId = r.product_id ? sellerIdByProduct.get(r.product_id) ?? null : null;
      return { ...r, seller_id: sellerId, seller_name: sellerId ? sellerNameById.get(sellerId) ?? null : null };
    })
  };
}
