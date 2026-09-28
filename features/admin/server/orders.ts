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
      .select("id, order_no, status, payment_status, payment_method, total, placed_at, created_at, user_id, delivery_fee, shipping_cost, shipping_courier")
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
  const b2cRows = (b2c.data ?? []) as Array<Record<string, unknown> & { id: string; order_type: "b2c" }>;
  const b2bRows = (b2b.data ?? []) as Array<Record<string, unknown> & { id: string; order_type: "b2b" }>;

  const sellersByOrderId = await getSellerNamesForOrders(
    b2cRows.map(r => r.id),
    b2bRows.map(r => r.id)
  );

  const merged = [...b2cRows, ...b2bRows].map(r => ({
    ...r,
    sellers: sellersByOrderId.get(r.id) ?? []
  })) as unknown as Array<Record<string, unknown> & { id: string; created_at: string; order_no: string }>;
  merged.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

  if (opts.q) {
    const term = opts.q.toLowerCase();
    return merged.filter(r => String(r.order_no ?? "").toLowerCase().includes(term));
  }
  return merged;
}

// Seller business name(s) per order, for the admin order list. A marketplace
// order can carry lines from more than one seller, so this returns an array —
// the table renders it as a comma list (or "Multiple sellers" when it's long).
// B2C resolves seller_id straight off order_items, falling back to the line's
// product when it's null; B2B order_items carry no seller_id at all, so those
// always go through the product (same trick as getAdminOrderDetail, just
// batched across every order on the page).
async function getSellerNamesForOrders(
  b2cOrderIds: string[],
  b2bOrderIds: string[]
): Promise<Map<string, string[]>> {
  const sb = await supabaseServer();
  const sellerIdsByOrder = new Map<string, Set<string>>();
  const addSeller = (orderId: string, sellerId: string | null) => {
    if (!sellerId) return;
    const set = sellerIdsByOrder.get(orderId) ?? new Set<string>();
    set.add(sellerId);
    sellerIdsByOrder.set(orderId, set);
  };

  const [b2cItemsRes, b2bItemsRes] = await Promise.all([
    b2cOrderIds.length > 0
      ? sb.from("order_items").select("order_id, product_id, seller_id").in("order_id", b2cOrderIds)
      : Promise.resolve({ data: [] as Array<{ order_id: string; product_id: string | null; seller_id: string | null }> }),
    b2bOrderIds.length > 0
      ? sb.from("b2b_order_items").select("order_id, product_id").in("order_id", b2bOrderIds)
      : Promise.resolve({ data: [] as Array<{ order_id: string; product_id: string | null }> })
  ]);

  const b2cItems = (b2cItemsRes.data ?? []) as Array<{
    order_id: string;
    product_id: string | null;
    seller_id: string | null;
  }>;
  const b2bItems = (b2bItemsRes.data ?? []) as Array<{ order_id: string; product_id: string | null }>;

  // Product lookup covers two cases: B2B lines (b2b_order_items has no
  // seller_id at all) and B2C lines written before migration 057, where
  // place_buy_now_order left seller_id null.
  const productIds = Array.from(
    new Set(
      [...b2bItems, ...b2cItems.filter(r => !r.seller_id)]
        .map(r => r.product_id)
        .filter((x): x is string => !!x)
    )
  );
  const { data: products } =
    productIds.length > 0
      ? await sb.from("products").select("id, seller_id").in("id", productIds)
      : { data: [] as Array<{ id: string; seller_id: string | null }> };
  const sellerIdByProduct = new Map((products ?? []).map(p => [p.id as string, p.seller_id as string | null]));

  for (const r of b2cItems) {
    addSeller(r.order_id, r.seller_id ?? (r.product_id ? sellerIdByProduct.get(r.product_id) ?? null : null));
  }
  for (const r of b2bItems) {
    addSeller(r.order_id, r.product_id ? sellerIdByProduct.get(r.product_id) ?? null : null);
  }

  const allSellerIds = Array.from(new Set(Array.from(sellerIdsByOrder.values()).flatMap(s => Array.from(s))));
  const nameById = await getSellerNameMap(allSellerIds);

  const result = new Map<string, string[]>();
  for (const [orderId, sellerIds] of sellerIdsByOrder) {
    result.set(
      orderId,
      Array.from(sellerIds)
        .map(id => nameById.get(id) ?? null)
        .filter((x): x is string => !!x)
        .sort()
    );
  }
  return result;
}

// ----------- Order detail -------------------------------------------------

export type AdminOrderAddress = {
  name: string;
  phone: string;
  /** Since migration 090; absent on orders placed before it. */
  alternate_phone?: string | null;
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
  // Which variant (Colour/Size/…) the customer actually bought — the jsonb
  // snapshot order_items captures at checkout (migration 047).
  variant_id: string | null;
  variant_attributes: Record<string, string> | null;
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
      .select(
        "id, product_id, name, brand, condition, image, qty, unit_price, line_total, seller_id, variant_id, variant_attributes"
      )
      .eq("order_id", id);

    const rows = (items ?? []) as Array<Omit<AdminOrderDetailItem, "seller_name">>;

    // Lines written before migration 057 (every Buy-now order) carry
    // seller_id = null — fall back to the product's current seller so the
    // Seller column is never blank for a line we can still attribute.
    const unattributedProductIds = Array.from(
      new Set(rows.filter(r => !r.seller_id && r.product_id).map(r => r.product_id as string))
    );
    const { data: fallbackProducts } =
      unattributedProductIds.length > 0
        ? await sb.from("products").select("id, seller_id").in("id", unattributedProductIds)
        : { data: [] as Array<{ id: string; seller_id: string | null }> };
    const fallbackSellerByProduct = new Map(
      (fallbackProducts ?? []).map(p => [p.id as string, p.seller_id as string | null])
    );
    const resolved = rows.map(r => ({
      ...r,
      seller_id: r.seller_id ?? (r.product_id ? fallbackSellerByProduct.get(r.product_id) ?? null : null)
    }));

    const sellerIds = Array.from(new Set(resolved.map(r => r.seller_id).filter(Boolean) as string[]));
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
      items: resolved.map(r => ({
        ...r,
        variant_attributes: r.variant_attributes ?? null,
        seller_name: r.seller_id ? sellerNameById.get(r.seller_id) ?? null : null
      }))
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
  // It also carries no variant snapshot: there is no B2B variant picker, so
  // every B2B line is the parent product (see migration 047's scope note).
  const rows = (items ?? []) as Array<
    Omit<AdminOrderDetailItem, "seller_id" | "seller_name" | "variant_id" | "variant_attributes">
  >;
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
      return {
        ...r,
        seller_id: sellerId,
        seller_name: sellerId ? sellerNameById.get(sellerId) ?? null : null,
        variant_id: null,
        variant_attributes: null
      };
    })
  };
}
