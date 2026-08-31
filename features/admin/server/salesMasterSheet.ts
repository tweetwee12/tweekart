import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthEmailMap } from "./_auth-users";

// ----------- Sales master sheet -------------------------------------------
// One row per sold line item (order_items for B2C, b2b_order_items for B2B),
// across every seller and every buyer — the full transaction log the admin
// asked for, not a per-seller/per-product rollup (see sellerMasterSheet.ts /
// productMasterSheet.ts for those). "Sold" means the order actually cleared:
// B2C = orders.payment_status 'paid' (COD included — flips to 'paid' at
// confirmation, same as customerMasterSheet.ts's spend definition); B2B =
// b2b_orders.status past receipt verification (B2B_PAID_STATUSES, mirrored
// from customerMasterSheet.ts).
//
// Both channels now carry a per-line commission snapshot (order_items /
// b2b_order_items, migration 037) — one commission_pct per seller, applied
// at checkout for both B2C and B2B. platform_charge reads that stored value
// directly rather than recomputing it, so it reflects the rate that actually
// applied at sale time even if the seller's rate changes later.

export type SaleChannel = "b2c" | "b2b";

export type SaleRow = {
  id: string; // order_item id — unique per row
  order_id: string;
  order_no: string;
  sold_at: string;
  channel: SaleChannel;
  product_id: string | null;
  product_name: string;
  product_image: string | null;
  product_condition: "new" | "refurbished";
  category_name: string | null;
  seller_business_name: string | null;
  customer_name: string | null;
  customer_email: string | null;
  qty: number;
  product_price: number; // current products.mrp × qty — list-price reference
  billing_price: number; // line_total actually billed to the customer
  platform_charge: number; // commission_amount, stored on the line at checkout (both channels)
};

export type SalesDateRangePreset = "today" | "week" | "month" | "year" | "all" | "custom";

// Plain calendar-day boundaries in server local time — same convention as
// sellerMasterSheet.ts / customerMasterSheet.ts's "start of this month" calc,
// not a timezone-aware IST calculation.
export function resolveSalesDateRange(
  preset: SalesDateRangePreset,
  customFrom?: string,
  customTo?: string
): { from: string | null; to: string | null } {
  const now = new Date();
  if (preset === "all") return { from: null, to: null };
  if (preset === "custom") {
    const from = customFrom ? new Date(`${customFrom}T00:00:00`).toISOString() : null;
    const to = customTo ? new Date(`${customTo}T23:59:59.999`).toISOString() : null;
    return { from, to };
  }
  let start: Date;
  if (preset === "today") {
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  } else if (preset === "week") {
    const day = now.getDay(); // 0 = Sun .. 6 = Sat
    const diffToMonday = day === 0 ? 6 : day - 1;
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToMonday);
  } else if (preset === "month") {
    start = new Date(now.getFullYear(), now.getMonth(), 1);
  } else {
    start = new Date(now.getFullYear(), 0, 1);
  }
  return { from: start.toISOString(), to: now.toISOString() };
}

const B2B_PAID_STATUSES = ["payment_verified", "confirmed", "packed", "shipped", "delivered"];
const ROW_LIMIT = 5000;

export type SalesMasterSheetFilter = {
  from?: string | null;
  to?: string | null;
  channel?: SaleChannel | "all";
  q?: string;
};

export async function getSalesMasterSheet(opts: SalesMasterSheetFilter = {}): Promise<SaleRow[]> {
  const sb = await supabaseServer();
  const { from, to, channel = "all" } = opts;
  const wantB2C = channel === "all" || channel === "b2c";
  const wantB2B = channel === "all" || channel === "b2b";

  type B2COrder = { id: string; order_no: string; placed_at: string; user_id: string; address_snapshot: { name?: string } | null };
  type B2BOrder = {
    id: string;
    order_no: string;
    submitted_at: string | null;
    created_at: string;
    user_id: string;
    address_snapshot: { name?: string } | null;
  };

  // Step 1: which orders actually count as a completed sale, in range.
  let b2cOrders: B2COrder[] = [];
  if (wantB2C) {
    let q = sb
      .from("orders")
      .select("id, order_no, placed_at, user_id, address_snapshot")
      .eq("payment_status", "paid")
      .not("placed_at", "is", null)
      .order("placed_at", { ascending: false })
      .limit(ROW_LIMIT);
    if (from) q = q.gte("placed_at", from);
    if (to) q = q.lte("placed_at", to);
    const { data, error } = await q;
    if (error) throw error;
    b2cOrders = (data ?? []) as B2COrder[];
  }

  let b2bOrders: B2BOrder[] = [];
  if (wantB2B) {
    // b2b_orders has no single "sold at" column (submitted_at can be null on
    // very old rows) — fetch by status only, then apply the date range in JS
    // against the resolved sold_at below.
    const { data, error } = await sb
      .from("b2b_orders")
      .select("id, order_no, submitted_at, created_at, user_id, address_snapshot")
      .in("status", B2B_PAID_STATUSES)
      .order("created_at", { ascending: false })
      .limit(ROW_LIMIT);
    if (error) throw error;
    b2bOrders = (data ?? []) as B2BOrder[];
    if (from || to) {
      b2bOrders = b2bOrders.filter(o => {
        const at = o.submitted_at ?? o.created_at;
        if (from && at < from) return false;
        if (to && at > to) return false;
        return true;
      });
    }
  }

  const b2cOrderById = new Map(b2cOrders.map(o => [o.id, o]));
  const b2bOrderById = new Map(b2bOrders.map(o => [o.id, o]));

  // Step 2: line items for those orders only.
  type ItemRow = {
    id: string;
    order_id: string;
    product_id: string | null;
    name: string;
    image: string | null;
    condition: "new" | "refurbished";
    qty: number;
    line_total: number;
    seller_id: string | null;
    commission_amount: number | null;
  };
  const [b2cItemsRes, b2bItemsRes] = await Promise.all([
    b2cOrders.length > 0
      ? sb
          .from("order_items")
          .select("id, order_id, product_id, name, image, condition, qty, line_total, seller_id, commission_amount")
          .in("order_id", b2cOrders.map(o => o.id))
      : Promise.resolve({ data: [] as ItemRow[], error: null }),
    b2bOrders.length > 0
      ? sb
          .from("b2b_order_items")
          .select("id, order_id, product_id, name, image, condition, qty, line_total, seller_id, commission_amount")
          .in("order_id", b2bOrders.map(o => o.id))
      : Promise.resolve({ data: [] as ItemRow[], error: null })
  ]);
  if (b2cItemsRes.error) throw b2cItemsRes.error;
  if (b2bItemsRes.error) throw b2bItemsRes.error;

  const b2cItems = (b2cItemsRes.data ?? []) as ItemRow[];
  const b2bItems = (b2bItemsRes.data ?? []) as ItemRow[];

  // Step 3: batch-resolve products (mrp, category, and — for historical rows
  // predating migration 037, which may still have a null seller_id — a
  // seller fallback), categories, sellers, and buyer emails.
  const productIds = Array.from(
    new Set([...b2cItems, ...b2bItems].map(r => r.product_id).filter((x): x is string => !!x))
  );
  const { data: productsData } = productIds.length > 0
    ? await sb.from("products").select("id, mrp, category_id, seller_id").in("id", productIds)
    : { data: [] as Array<{ id: string; mrp: number; category_id: string | null; seller_id: string | null }> };
  const productById = new Map((productsData ?? []).map(p => [p.id, p]));

  const categoryIds = Array.from(
    new Set(Array.from(productById.values()).map(p => p.category_id).filter((x): x is string => !!x))
  );
  const { data: categoriesData } = categoryIds.length > 0
    ? await sb.from("categories").select("id, name").in("id", categoryIds)
    : { data: [] as Array<{ id: string; name: string }> };
  const categoryById = new Map((categoriesData ?? []).map(c => [c.id, c.name]));

  const sellerIds = Array.from(
    new Set([
      ...b2cItems.map(r => r.seller_id).filter((x): x is string => !!x),
      ...b2bItems.map(r => r.seller_id).filter((x): x is string => !!x),
      ...Array.from(productById.values()).map(p => p.seller_id).filter((x): x is string => !!x)
    ])
  );
  const { data: sellersData } = sellerIds.length > 0
    ? await sb.from("sellers").select("user_id, business_name").in("user_id", sellerIds)
    : { data: [] as Array<{ user_id: string; business_name: string }> };
  const sellerById = new Map((sellersData ?? []).map(s => [s.user_id, s.business_name]));

  const emailById = await getAuthEmailMap();

  const rows: SaleRow[] = [];

  for (const it of b2cItems) {
    const order = b2cOrderById.get(it.order_id);
    if (!order) continue;
    const product = it.product_id ? productById.get(it.product_id) : undefined;
    const sellerName = it.seller_id
      ? sellerById.get(it.seller_id) ?? null
      : product?.seller_id
        ? sellerById.get(product.seller_id) ?? null
        : null;
    rows.push({
      id: it.id,
      order_id: it.order_id,
      order_no: order.order_no,
      sold_at: order.placed_at,
      channel: "b2c",
      product_id: it.product_id,
      product_name: it.name,
      product_image: it.image,
      product_condition: it.condition,
      category_name: product?.category_id ? categoryById.get(product.category_id) ?? null : null,
      seller_business_name: sellerName,
      customer_name: order.address_snapshot?.name ?? null,
      customer_email: emailById.get(order.user_id) ?? null,
      qty: it.qty,
      product_price: (product?.mrp ?? Math.round(it.line_total / Math.max(1, it.qty))) * it.qty,
      billing_price: it.line_total,
      platform_charge: it.commission_amount ?? 0
    });
  }

  for (const it of b2bItems) {
    const order = b2bOrderById.get(it.order_id);
    if (!order) continue;
    const product = it.product_id ? productById.get(it.product_id) : undefined;
    const sellerName = it.seller_id
      ? sellerById.get(it.seller_id) ?? null
      : product?.seller_id
        ? sellerById.get(product.seller_id) ?? null
        : null;
    rows.push({
      id: it.id,
      order_id: it.order_id,
      order_no: order.order_no,
      sold_at: order.submitted_at ?? order.created_at,
      channel: "b2b",
      product_id: it.product_id,
      product_name: it.name,
      product_image: it.image,
      product_condition: it.condition,
      category_name: product?.category_id ? categoryById.get(product.category_id) ?? null : null,
      seller_business_name: sellerName,
      customer_name: order.address_snapshot?.name ?? null,
      customer_email: emailById.get(order.user_id) ?? null,
      qty: it.qty,
      product_price: (product?.mrp ?? Math.round(it.line_total / Math.max(1, it.qty))) * it.qty,
      billing_price: it.line_total,
      platform_charge: it.commission_amount ?? 0
    });
  }

  rows.sort((a, b) => (a.sold_at < b.sold_at ? 1 : -1));

  const term = opts.q?.trim().toLowerCase();
  if (!term) return rows;
  return rows.filter(
    r =>
      r.product_name.toLowerCase().includes(term) ||
      r.order_no.toLowerCase().includes(term) ||
      r.seller_business_name?.toLowerCase().includes(term) ||
      r.customer_name?.toLowerCase().includes(term) ||
      r.customer_email?.toLowerCase().includes(term) ||
      r.category_name?.toLowerCase().includes(term)
  );
}
