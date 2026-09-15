import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthEmailMap } from "./_auth-users";
import { LOW_STOCK_THRESHOLD } from "@/features/seller/types";
import { listSellerProducts, listPayouts } from "@/features/seller/server";
import type { SellerProduct, Payout } from "@/features/seller/types";

// ----------- Seller master sheet ------------------------------------------
// One row per seller, rolling up everything an admin needs to audit a seller
// at a glance: contact + KYC, product mix (active/pending/rejected), stock
// on hand, this-month sales, payout history, and returns filed against their
// orders. Mirrors the shape of getCustomerMasterSheet (see customerMasterSheet.ts).
//
// Sales figures combine both channels: B2C from order_items (orders.placed_at
// as the sale date) and B2B from b2b_order_items (b2b_orders.submitted_at ??
// created_at), counting only orders that actually cleared — B2B considers a
// sale real once past receipt verification (B2B_PAID_STATUSES, same
// definition customerMasterSheet.ts uses). Both tables carry seller_id and
// net_to_seller directly since migration 037. Returns stay B2C-only — the
// `returns` table has no B2B equivalent in the schema.

// B2B settles by verified bank transfer; a sale only "counts" once it's past
// receipt verification. Mirrors customerMasterSheet.ts's B2B_PAID_STATUSES.
const B2B_PAID_STATUSES = ["payment_verified", "confirmed", "packed", "shipped", "delivered"];

export type SellerMasterRow = {
  seller_id: string;
  business_name: string;
  email: string | null;
  phone: string | null;
  gst_number: string | null;
  pan_number: string | null;
  address_line1: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  status: "active" | "suspended" | "pending";
  commission_pct: number;
  joined_at: string;
  products_total: number;
  products_active: number;
  products_pending: number;
  products_rejected: number;
  inventory_units: number;
  low_stock_count: number;
  monthly_sales: number;
  monthly_net: number;
  payouts_paid: number;
  payouts_pending: number;
  last_payout_at: string | null;
  returns_count: number;
  returns_refunded: number;
};

export async function getSellerMasterSheet(opts: { q?: string } = {}): Promise<SellerMasterRow[]> {
  const sb = await supabaseServer();
  const startMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();

  const { data: sellers, error } = await sb
    .from("sellers")
    .select("user_id, business_name, commission_pct, created_at, contact_phone, gst_number, pan_number")
    .order("business_name", { ascending: true });
  if (error) throw error;
  const base = sellers ?? [];
  if (base.length === 0) return [];

  const ids = base.map(s => s.user_id as string);

  const [profilesRes, appsRes, productsRes, payoutsRes, salesRes, b2bSalesRes, emailById] = await Promise.all([
    sb.from("user_profiles").select("user_id, status").in("user_id", ids),
    sb
      .from("seller_applications")
      .select("user_id, contact_phone, contact_email, gst_number, pan_number, pickup_address")
      .in("user_id", ids),
    sb.from("products").select("seller_id, approval_status, visible, stock").in("seller_id", ids),
    sb.from("payouts").select("seller_id, net, status, paid_at").in("seller_id", ids),
    sb
      .from("order_items")
      .select("seller_id, line_total, net_to_seller, orders!inner(placed_at)")
      .in("seller_id", ids)
      .gte("orders.placed_at", startMonth),
    // B2B has no single "sold at" column to filter by at the DB level
    // (submitted_at can be null) — fetch every past-verification row for
    // these sellers and apply the month cutoff in JS below.
    sb
      .from("b2b_order_items")
      .select("seller_id, line_total, net_to_seller, b2b_orders!inner(status, submitted_at, created_at)")
      .in("seller_id", ids)
      .in("b2b_orders.status", B2B_PAID_STATUSES),
    getAuthEmailMap()
  ]);

  const statusById = new Map((profilesRes.data ?? []).map(p => [p.user_id, p.status as SellerMasterRow["status"]]));

  type App = {
    user_id: string;
    contact_phone: string | null;
    contact_email: string | null;
    gst_number: string | null;
    pan_number: string | null;
    pickup_address: { line1?: string; city?: string; state?: string; pincode?: string } | null;
  };
  const appById = new Map((appsRes.data ?? []).map((a: App) => [a.user_id, a]));

  // Products: total/active/pending/rejected counts + stock-on-hand for approved listings.
  type ProductAgg = {
    total: number;
    active: number;
    pending: number;
    rejected: number;
    inventory_units: number;
    low_stock_count: number;
  };
  const productAgg = new Map<string, ProductAgg>();
  for (const p of (productsRes.data ?? []) as Array<{
    seller_id: string;
    approval_status: string;
    visible: boolean;
    stock: number;
  }>) {
    const agg = productAgg.get(p.seller_id) ?? {
      total: 0,
      active: 0,
      pending: 0,
      rejected: 0,
      inventory_units: 0,
      low_stock_count: 0
    };
    agg.total += 1;
    if (p.approval_status === "approved") {
      if (p.visible) agg.active += 1;
      agg.inventory_units += p.stock;
      if (p.stock < LOW_STOCK_THRESHOLD) agg.low_stock_count += 1;
    } else if (p.approval_status === "pending") {
      agg.pending += 1;
    } else if (p.approval_status === "rejected") {
      agg.rejected += 1;
    }
    productAgg.set(p.seller_id, agg);
  }

  // Payouts: lifetime paid vs. still owed, plus most recent payout date.
  type PayoutAgg = { paid: number; pending: number; last_payout_at: string | null };
  const payoutAgg = new Map<string, PayoutAgg>();
  for (const p of (payoutsRes.data ?? []) as Array<{
    seller_id: string;
    net: number;
    status: string;
    paid_at: string | null;
  }>) {
    const agg = payoutAgg.get(p.seller_id) ?? { paid: 0, pending: 0, last_payout_at: null };
    if (p.status === "paid") {
      agg.paid += p.net;
      if (!agg.last_payout_at || (p.paid_at && p.paid_at > agg.last_payout_at)) agg.last_payout_at = p.paid_at;
    } else if (p.status === "pending" || p.status === "payable" || p.status === "processing") {
      agg.pending += p.net;
    }
    payoutAgg.set(p.seller_id, agg);
  }

  // This month's sales, combining B2C (order_items placed since the 1st) and
  // B2B (b2b_order_items past verification, submitted/created since the 1st).
  type SalesAgg = { gross: number; net: number };
  const salesAgg = new Map<string, SalesAgg>();
  for (const r of (salesRes.data ?? []) as Array<{ seller_id: string; line_total: number; net_to_seller: number | null }>) {
    const agg = salesAgg.get(r.seller_id) ?? { gross: 0, net: 0 };
    agg.gross += r.line_total;
    agg.net += r.net_to_seller ?? 0;
    salesAgg.set(r.seller_id, agg);
  }
  type B2BOrderEmbed = { submitted_at: string | null; created_at: string };
  for (const r of (b2bSalesRes.data ?? []) as Array<{
    seller_id: string;
    line_total: number;
    net_to_seller: number | null;
    b2b_orders: B2BOrderEmbed | B2BOrderEmbed[] | null;
  }>) {
    const order = Array.isArray(r.b2b_orders) ? r.b2b_orders[0] : r.b2b_orders;
    const soldAt = order?.submitted_at ?? order?.created_at ?? null;
    if (!soldAt || soldAt < startMonth) continue;
    const agg = salesAgg.get(r.seller_id) ?? { gross: 0, net: 0 };
    agg.gross += r.line_total;
    agg.net += r.net_to_seller ?? 0;
    salesAgg.set(r.seller_id, agg);
  }

  // Returns aren't seller-scoped directly (a return is per-order, not per-item).
  // Find orders that contain this seller's items, then count returns filed
  // against those orders.
  const returnsAgg = new Map<string, { count: number; refunded: number }>();
  const { data: itemOrders } = await sb.from("order_items").select("seller_id, order_id").in("seller_id", ids);
  const sellersByOrder = new Map<string, Set<string>>();
  for (const r of (itemOrders ?? []) as Array<{ seller_id: string; order_id: string }>) {
    const set = sellersByOrder.get(r.order_id) ?? new Set<string>();
    set.add(r.seller_id);
    sellersByOrder.set(r.order_id, set);
  }
  const orderIds = [...sellersByOrder.keys()];
  if (orderIds.length > 0) {
    const { data: returns } = await sb
      .from("returns")
      .select("order_id, status, refund_amount")
      .in("order_id", orderIds);
    for (const ret of (returns ?? []) as Array<{ order_id: string; status: string; refund_amount: number | null }>) {
      const sellerIds = sellersByOrder.get(ret.order_id);
      if (!sellerIds) continue;
      for (const sid of sellerIds) {
        const agg = returnsAgg.get(sid) ?? { count: 0, refunded: 0 };
        agg.count += 1;
        if (ret.status === "refunded") agg.refunded += ret.refund_amount ?? 0;
        returnsAgg.set(sid, agg);
      }
    }
  }

  const rows: SellerMasterRow[] = base.map(s => {
    const app = appById.get(s.user_id as string);
    const products = productAgg.get(s.user_id as string) ?? {
      total: 0,
      active: 0,
      pending: 0,
      rejected: 0,
      inventory_units: 0,
      low_stock_count: 0
    };
    const payouts = payoutAgg.get(s.user_id as string) ?? { paid: 0, pending: 0, last_payout_at: null };
    const sales = salesAgg.get(s.user_id as string) ?? { gross: 0, net: 0 };
    const returns = returnsAgg.get(s.user_id as string) ?? { count: 0, refunded: 0 };
    return {
      seller_id: s.user_id as string,
      business_name: s.business_name as string,
      email: emailById.get(s.user_id as string) ?? app?.contact_email ?? null,
      // Live, admin-verified identity first (migration 061); the approved
      // application is the fallback for sellers who never changed it.
      phone: (s.contact_phone as string | null) ?? app?.contact_phone ?? null,
      gst_number: (s.gst_number as string | null) ?? app?.gst_number ?? null,
      pan_number: (s.pan_number as string | null) ?? app?.pan_number ?? null,
      address_line1: app?.pickup_address?.line1 ?? null,
      city: app?.pickup_address?.city ?? null,
      state: app?.pickup_address?.state ?? null,
      pincode: app?.pickup_address?.pincode ?? null,
      status: statusById.get(s.user_id as string) ?? "active",
      commission_pct: s.commission_pct as number,
      joined_at: s.created_at as string,
      products_total: products.total,
      products_active: products.active,
      products_pending: products.pending,
      products_rejected: products.rejected,
      inventory_units: products.inventory_units,
      low_stock_count: products.low_stock_count,
      monthly_sales: sales.gross,
      monthly_net: sales.net,
      payouts_paid: payouts.paid,
      payouts_pending: payouts.pending,
      last_payout_at: payouts.last_payout_at,
      returns_count: returns.count,
      returns_refunded: returns.refunded
    };
  });

  const term = opts.q?.trim().toLowerCase();
  if (!term) return rows;
  return rows.filter(
    r =>
      r.business_name.toLowerCase().includes(term) ||
      r.email?.toLowerCase().includes(term) ||
      r.phone?.toLowerCase().includes(term) ||
      r.gst_number?.toLowerCase().includes(term) ||
      r.pan_number?.toLowerCase().includes(term)
  );
}

// ----------- Seller detail (admin drill-down) -----------------------------
// The "View" link on a master-sheet row — a read-only admin view of exactly
// what the seller sees on their own Inventory/Payments pages. Reuses the
// seller-facing queries directly (listSellerProducts/listPayouts already take
// an explicit sellerId, not the caller's own session, so they're safe to call
// from an admin-gated page).

export type SellerMasterProductRow = SellerProduct & {
  description: string | null;
  monthly_sales: number;
  total_sales: number;
};

export type SellerMasterDetail = {
  seller_id: string;
  business_name: string;
  email: string | null;
  phone: string | null;
  gst_number: string | null;
  pan_number: string | null;
  address_line1: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  status: "active" | "suspended" | "pending";
  commission_pct: number;
  joined_at: string;
  monthly_sales: number;
  monthly_net: number;
  products: SellerMasterProductRow[];
  payouts: Payout[];
};

export async function getSellerMasterSheetDetail(sellerId: string): Promise<SellerMasterDetail | null> {
  const sb = await supabaseServer();
  const startMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();

  const [
    sellerRes,
    profileRes,
    appRes,
    emailById,
    rawProducts,
    payouts,
    salesRes,
    productSalesRes,
    productSalesMonthRes,
    b2bSalesRes,
    descriptionsRes
  ] = await Promise.all([
    sb.from("sellers").select("user_id, business_name, commission_pct, created_at, contact_phone, gst_number, pan_number").eq("user_id", sellerId).maybeSingle(),
    sb.from("user_profiles").select("status").eq("user_id", sellerId).maybeSingle(),
    sb
      .from("seller_applications")
      .select("contact_phone, contact_email, gst_number, pan_number, pickup_address")
      .eq("user_id", sellerId)
      .maybeSingle(),
    getAuthEmailMap(),
    listSellerProducts(sellerId),
    listPayouts(sellerId),
    sb
      .from("order_items")
      .select("line_total, net_to_seller, orders!inner(placed_at)")
      .eq("seller_id", sellerId)
      .gte("orders.placed_at", startMonth),
    // All-time revenue per product (for the "Total sales" column).
    sb.from("order_items").select("product_id, line_total").eq("seller_id", sellerId).not("product_id", "is", null),
    // This-month revenue per product (for the "Monthly sales" column).
    sb
      .from("order_items")
      .select("product_id, line_total, orders!inner(placed_at)")
      .eq("seller_id", sellerId)
      .not("product_id", "is", null)
      .gte("orders.placed_at", startMonth),
    // B2B sales past receipt verification, all-time — split into this-month
    // vs. all-time in JS below (b2b_orders has no single indexed "sold at"
    // column to filter by, and submitted_at can be null on old rows).
    sb
      .from("b2b_order_items")
      .select("product_id, line_total, net_to_seller, b2b_orders!inner(status, submitted_at, created_at)")
      .eq("seller_id", sellerId)
      .in("b2b_orders.status", B2B_PAID_STATUSES),
    // Description isn't part of listSellerProducts' SELLER_PRODUCT_SELECT (the
    // seller Inventory/Products pages don't need it) — fetched separately here
    // rather than widening that shared query for an admin-only display need.
    sb.from("products").select("id, description").eq("seller_id", sellerId)
  ]);
  if (sellerRes.error) throw sellerRes.error;
  if (!sellerRes.data) return null;

  const totalByProduct = new Map<string, number>();
  for (const r of (productSalesRes.data ?? []) as Array<{ product_id: string; line_total: number }>) {
    totalByProduct.set(r.product_id, (totalByProduct.get(r.product_id) ?? 0) + r.line_total);
  }
  const monthByProduct = new Map<string, number>();
  for (const r of (productSalesMonthRes.data ?? []) as Array<{ product_id: string; line_total: number }>) {
    monthByProduct.set(r.product_id, (monthByProduct.get(r.product_id) ?? 0) + r.line_total);
  }

  type B2BOrderEmbed = { submitted_at: string | null; created_at: string };
  let b2bMonthGross = 0;
  let b2bMonthNet = 0;
  for (const r of (b2bSalesRes.data ?? []) as Array<{
    product_id: string | null;
    line_total: number;
    net_to_seller: number | null;
    b2b_orders: B2BOrderEmbed | B2BOrderEmbed[] | null;
  }>) {
    const order = Array.isArray(r.b2b_orders) ? r.b2b_orders[0] : r.b2b_orders;
    const soldAt = order?.submitted_at ?? order?.created_at ?? null;
    const isThisMonth = !!soldAt && soldAt >= startMonth;

    if (isThisMonth) {
      b2bMonthGross += r.line_total;
      b2bMonthNet += r.net_to_seller ?? 0;
    }
    if (r.product_id) {
      totalByProduct.set(r.product_id, (totalByProduct.get(r.product_id) ?? 0) + r.line_total);
      if (isThisMonth) monthByProduct.set(r.product_id, (monthByProduct.get(r.product_id) ?? 0) + r.line_total);
    }
  }
  const descById = new Map((descriptionsRes.data ?? []).map(d => [d.id, d.description as string | null]));
  const products: SellerMasterProductRow[] = rawProducts.map(p => ({
    ...p,
    description: descById.get(p.id) ?? null,
    monthly_sales: monthByProduct.get(p.id) ?? 0,
    total_sales: totalByProduct.get(p.id) ?? 0
  }));

  const b2cSales = (salesRes.data ?? []).reduce(
    (s, r: { line_total: number; net_to_seller: number | null }) => ({
      gross: s.gross + r.line_total,
      net: s.net + (r.net_to_seller ?? 0)
    }),
    { gross: 0, net: 0 }
  );
  const sales = { gross: b2cSales.gross + b2bMonthGross, net: b2cSales.net + b2bMonthNet };

  const app = appRes.data as {
    contact_phone: string | null;
    contact_email: string | null;
    gst_number: string | null;
    pan_number: string | null;
    pickup_address: { line1?: string; city?: string; state?: string; pincode?: string } | null;
  } | null;
  const live = sellerRes.data as unknown as {
    contact_phone: string | null;
    gst_number: string | null;
    pan_number: string | null;
  } | null;

  return {
    seller_id: sellerId,
    business_name: sellerRes.data.business_name,
    email: emailById.get(sellerId) ?? app?.contact_email ?? null,
    // Live, admin-verified identity first (migration 061); the approved
    // application is the fallback for sellers who never changed it.
    phone: live?.contact_phone ?? app?.contact_phone ?? null,
    gst_number: live?.gst_number ?? app?.gst_number ?? null,
    pan_number: live?.pan_number ?? app?.pan_number ?? null,
    address_line1: app?.pickup_address?.line1 ?? null,
    city: app?.pickup_address?.city ?? null,
    state: app?.pickup_address?.state ?? null,
    pincode: app?.pickup_address?.pincode ?? null,
    status: (profileRes.data?.status as SellerMasterDetail["status"]) ?? "active",
    commission_pct: sellerRes.data.commission_pct,
    joined_at: sellerRes.data.created_at,
    monthly_sales: sales.gross,
    monthly_net: sales.net,
    products,
    payouts
  };
}
