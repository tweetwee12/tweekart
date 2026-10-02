import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getWallet, type Wallet } from "@/features/finance/server";
import { getAuthEmailMap } from "./_auth-users";
import { PAGE_SIZE, addDays, daysBetween, type SalesFilters, type SalesQuery } from "../sales-query";

// Admin → Sales (migration 097). Every figure is aggregated in Postgres by the
// admin_sales_* functions over sales_line_facts(), which reads each order's
// frozen money (order_financial_snapshots, the B2B line stamps, refunds,
// agent_ledger) — never a current price or rate. This module only shapes the
// query and the result. Callers must have passed requireAdmin().

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ChannelFigures = {
  orders: number;
  units: number;
  gross: number;
  discount: number;
  refunds: number;
  net: number;
  commission: number;
  seller_earnings: number;
  cod_gross: number;
  razorpay_gross: number;
  bank_transfer_gross: number;
  agent_gross: number;
  agent_reward: number;
  /** (list price − sold price) × qty, over lines that recorded a list price. */
  list_discount: number;
  list_recorded: number;
  lines: number;
};

export type SalesOverview = {
  gross: number;
  discount: number;
  refunds: number;
  net: number;
  orders: number;
  units: number;
  refunded_units: number;
  commission: number;
  commission_booked: number;
  commission_reversed: number;
  seller_earnings: number;
  earnings_reversed: number;
  agent_reward: number;
  cancelled_orders: number;
  cancelled_gross: number;
  b2c: ChannelFigures;
  b2b: ChannelFigures;
};

export type TrendPoint = {
  bucket: string;
  gross: number;
  net: number;
  commission: number;
  b2c: number;
  b2b: number;
  orders: number;
  units: number;
};

export type TransactionRow = {
  channel: "b2c" | "b2b";
  order_id: string;
  order_no: string;
  sold_at: string;
  customer_id: string;
  customer_name: string | null;
  customer_email: string | null;
  order_status: string;
  payment_method: string;
  payment_status: string;
  refund_status: string;
  financial_status: string | null;
  sellers: string[];
  products: string[];
  qty: number;
  gross: number;
  discount: number;
  shipping: number;
  tax: number;
  net: number;
  commission: number;
  seller_earnings: number;
  refund: number;
  order_total: number;
};

export type SellerSalesRow = {
  seller_id: string;
  seller_name: string | null;
  orders: number;
  units: number;
  gross: number;
  discount: number;
  refunds: number;
  net: number;
  commission: number;
  seller_earnings: number;
  paid: number;
  pending_payout: number;
};

export type ProductPerformanceRow = {
  product_id: string | null;
  product_name: string;
  sku: string | null;
  seller_name: string | null;
  category_name: string | null;
  units: number;
  orders: number;
  gross: number;
  net: number;
  asp: number | null;
  refunded_units: number;
  current_stock: number | null;
};

export type CategoryFigures = { gross: number; net: number; units: number; orders: number; commission: number; refunds: number };
export type CategoryNode = CategoryFigures & {
  key: string;
  level: 1 | 2 | 3 | 4;
  label: string;
  /** Links the product level to its listing. */
  product_id: string | null;
  children: CategoryNode[];
};

export type AgentSalesRow = {
  agent_id: string;
  agent_name: string;
  referral_code: string;
  referred: number;
  referred_in_period: number;
  buying_customers: number;
  orders: number;
  gross: number;
  net: number;
  coins_earned: number;
  coins_reversed: number;
};

export type Paged<T> = { total: number; rows: T[] };

// ---------------------------------------------------------------------------
// Query → the SQL filter
// ---------------------------------------------------------------------------

/** India midnight at the start of `date`, as an instant. */
function istStart(date: string): string {
  return `${date}T00:00:00+05:30`;
}

type RpcFilter = Record<string, string | boolean | undefined>;

export function rpcFilter(q: Pick<SalesQuery, "fromDate" | "toDate">, f: SalesFilters, extra: RpcFilter = {}): RpcFilter {
  return {
    from: istStart(q.fromDate),
    to: istStart(addDays(q.toDate, 1)),
    channel: f.channel,
    seller_id: f.seller_id,
    category_id: f.category_id,
    brand_id: f.brand_id,
    condition: f.condition,
    payment_method: f.payment_method,
    payment_status: f.payment_status,
    order_status: f.order_status,
    refund_status: f.refund_status,
    q: f.q,
    // Cancelled, rejected and failed orders are not sales; they are listed
    // only when the admin filters for them.
    include_non_sales:
      f.order_status === "cancelled" || f.order_status === "rejected" || f.payment_status === "failed" || undefined,
    ...extra
  };
}

/** The equal-length period immediately before this one. */
export function previousPeriod(q: SalesQuery): { fromDate: string; toDate: string; days: number } {
  const days = daysBetween(q.fromDate, q.toDate) + 1;
  return { fromDate: addDays(q.fromDate, -days), toDate: addDays(q.fromDate, -1), days };
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabaseAdmin().rpc(fn, args);
  if (error) throw new Error(`${fn} failed: ${error.message}`);
  return data as T;
}

const EMPTY_CHANNEL: ChannelFigures = {
  orders: 0, units: 0, gross: 0, discount: 0, refunds: 0, net: 0, commission: 0, seller_earnings: 0,
  cod_gross: 0, razorpay_gross: 0, bank_transfer_gross: 0, agent_gross: 0, agent_reward: 0,
  list_discount: 0, list_recorded: 0, lines: 0
};

function normaliseOverview(raw: Record<string, unknown>): SalesOverview {
  const o = raw as unknown as SalesOverview;
  return {
    ...o,
    b2c: { ...EMPTY_CHANNEL, ...((raw.b2c as ChannelFigures | null) ?? {}) },
    b2b: { ...EMPTY_CHANNEL, ...((raw.b2b as ChannelFigures | null) ?? {}) }
  };
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export async function getSalesOverview(q: SalesQuery, extra: RpcFilter = {}): Promise<{
  current: SalesOverview;
  previous: SalesOverview;
  previousDays: number;
}> {
  const prev = previousPeriod(q);
  const [cur, before] = await Promise.all([
    rpc<Record<string, unknown>>("admin_sales_overview", { p: rpcFilter(q, q.filters, extra) }),
    rpc<Record<string, unknown>>("admin_sales_overview", { p: rpcFilter(prev, q.filters, extra) })
  ]);
  return { current: normaliseOverview(cur), previous: normaliseOverview(before), previousDays: prev.days };
}

export async function getSalesTrend(q: SalesQuery, extra: RpcFilter = {}, grain = q.grain): Promise<TrendPoint[]> {
  return rpc<TrendPoint[]>("admin_sales_trend", { p: rpcFilter(q, q.filters, extra), p_grain: grain });
}

export async function listSalesTransactions(
  q: SalesQuery,
  opts: { extra?: RpcFilter; limit?: number; offset?: number } = {}
): Promise<Paged<TransactionRow>> {
  return rpc<Paged<TransactionRow>>("admin_sales_transactions", {
    p: rpcFilter(q, q.filters, opts.extra),
    p_sort: q.sort,
    p_dir: q.dir,
    p_limit: opts.limit ?? PAGE_SIZE,
    p_offset: opts.offset ?? (q.page - 1) * PAGE_SIZE
  });
}

export async function listSellerSales(
  q: SalesQuery,
  opts: { limit?: number; offset?: number } = {}
): Promise<Paged<SellerSalesRow>> {
  return rpc<Paged<SellerSalesRow>>("admin_sales_sellers", {
    p: rpcFilter(q, q.filters),
    p_sort: q.sort,
    p_dir: q.dir,
    p_limit: opts.limit ?? PAGE_SIZE,
    p_offset: opts.offset ?? (q.page - 1) * PAGE_SIZE
  });
}

export async function listProductPerformance(
  q: SalesQuery,
  opts: { extra?: RpcFilter; limit?: number; offset?: number; sort?: string; dir?: "asc" | "desc" } = {}
): Promise<Paged<ProductPerformanceRow>> {
  return rpc<Paged<ProductPerformanceRow>>("admin_sales_products", {
    p: rpcFilter(q, q.filters, opts.extra),
    p_sort: opts.sort ?? q.sort,
    p_dir: opts.dir ?? q.dir,
    p_limit: opts.limit ?? PAGE_SIZE,
    p_offset: opts.offset ?? (q.page - 1) * PAGE_SIZE
  });
}

type CategoryRaw = CategoryFigures & {
  level: 1 | 2 | 3 | 4;
  root_id: string | null;
  root_name: string | null;
  sub_id: string | null;
  sub_name: string | null;
  brand_id: string | null;
  brand_name: string | null;
  product_id: string | null;
  product_name: string | null;
};

/** Category → subcategory → brand → product, largest first at every level. */
export async function getCategoryPerformance(q: SalesQuery, extra: RpcFilter = {}): Promise<CategoryNode[]> {
  const rows = await rpc<CategoryRaw[]>("admin_sales_categories", { p: rpcFilter(q, q.filters, extra) });
  const fig = (r: CategoryRaw): CategoryFigures => ({
    gross: r.gross, net: r.net, units: r.units, orders: r.orders, commission: r.commission, refunds: r.refunds
  });
  const keyOf = (r: CategoryRaw, level: number) =>
    [r.root_id ?? "none", level >= 2 ? r.sub_id ?? "none" : "", level >= 3 ? r.brand_id ?? "none" : "", level >= 4 ? r.product_id ?? r.product_name ?? "none" : ""]
      .slice(0, level)
      .join("/");
  const nodes = new Map<string, CategoryNode>();
  // Rows arrive gross-descending; parents are created before children so order holds.
  for (const level of [1, 2, 3, 4] as const) {
    for (const r of rows.filter(x => x.level === level)) {
      const label =
        level === 1 ? r.root_name ?? "Uncategorised"
        : level === 2 ? r.sub_name ?? "No subcategory"
        : level === 3 ? r.brand_name ?? "No brand"
        : r.product_name ?? "Unnamed product";
      const node: CategoryNode = { ...fig(r), key: keyOf(r, level), level, label, product_id: level === 4 ? r.product_id : null, children: [] };
      nodes.set(node.key, node);
      if (level > 1) nodes.get(keyOf(r, level - 1))?.children.push(node);
    }
  }
  return Array.from(nodes.values()).filter(n => n.level === 1);
}

export async function listAgentSales(q: SalesQuery, extra: RpcFilter = {}): Promise<AgentSalesRow[]> {
  return rpc<AgentSalesRow[]>("admin_sales_agents", { p: rpcFilter(q, q.filters, extra) });
}

// ---------------------------------------------------------------------------
// Filter options
// ---------------------------------------------------------------------------

export type SalesFilterOptions = {
  sellers: Array<{ id: string; name: string }>;
  categories: Array<{ id: string; name: string; parent_id: string | null }>;
  brands: Array<{ id: string; name: string }>;
};

export async function getSalesFilterOptions(): Promise<SalesFilterOptions> {
  const sb = supabaseAdmin();
  const [s, c, b] = await Promise.all([
    sb.from("sellers").select("user_id, business_name").order("business_name"),
    sb.from("categories").select("id, name, parent_id").order("name"),
    sb.from("brands").select("id, name").order("name")
  ]);
  if (s.error) throw new Error(`sellers: ${s.error.message}`);
  if (c.error) throw new Error(`categories: ${c.error.message}`);
  if (b.error) throw new Error(`brands: ${b.error.message}`);
  return {
    sellers: (s.data ?? []).map(r => ({ id: r.user_id as string, name: (r.business_name as string) || "Unnamed seller" })),
    categories: (c.data ?? []) as SalesFilterOptions["categories"],
    brands: (b.data ?? []) as SalesFilterOptions["brands"]
  };
}

// ---------------------------------------------------------------------------
// One sale, for the drawer
// ---------------------------------------------------------------------------

export type SaleDetailLine = {
  id: string;
  product_id: string | null;
  name: string;
  variant: Record<string, string> | null;
  seller_id: string | null;
  seller_name: string | null;
  qty: number;
  unit_price: number;
  list_price: number | null;
  line_total: number;
  tier_label: string | null;
  commission_pct: number | null;
  status: string | null;
};

export type SaleParcel = {
  seller_id: string;
  seller_name: string | null;
  status: string | null;
  delivery_fee: number;
  gross: number;
  commission: number;
  platform_fee: number;
  gst_on_fees: number;
  seller_shipping: number;
  tcs: number;
  tds: number;
  settlement: number;
  posted_at: string | null;
  awb: string | null;
  courier: string | null;
};

export type SaleRefund = {
  id: string;
  cause: string;
  amount: number;
  method: string;
  status: string;
  reference: string | null;
  created_at: string;
  processed_at: string | null;
  return_id: string | null;
};

export type SaleDetail = {
  channel: "b2c" | "b2b";
  id: string;
  order_no: string;
  sold_at: string;
  order_status: string;
  payment_method: string;
  payment_status: string;
  refund_status: string;
  financial_status: string | null;
  customer: { id: string; name: string | null; email: string | null; phone: string | null; address: string | null };
  payment: { razorpay_order_id: string | null; razorpay_payment_id: string | null; receipt_status: string | null; verified_at: string | null };
  coupon: { code: string; discount: number } | null;
  lines: SaleDetailLine[];
  parcels: SaleParcel[];
  refunds: SaleRefund[];
  returns: Array<{ id: string; status: string; reason: string; refund_amount: number | null; created_at: string }>;
  agent: { id: string; name: string; code: string; reward: number; reversed: number } | null;
  money: {
    list_subtotal: number | null;
    product_discount: number | null;
    subtotal: number;
    coupon_discount: number;
    merchandise_total: number;
    shipping: number;
    tax: number;
    customer_payable: number;
    commission: number;
    commission_reversed: number;
    seller_earnings: number;
    earnings_reversed: number;
    agent_reward: number;
    refunds: number;
    net_sales: number;
  };
};

function address(a: Record<string, unknown> | null): string | null {
  if (!a) return null;
  const parts = [a.line1, a.line2, a.city, a.state, a.pincode].filter(v => typeof v === "string" && v.trim());
  return parts.length ? parts.join(", ") : null;
}

/** The order's lines as the reports see them, so the drawer adds up to the table row. */
async function factsFor(orderNo: string, soldAt: string): Promise<Array<Record<string, number | string | null>>> {
  const day = soldAt.slice(0, 10);
  const { data, error } = await supabaseAdmin().rpc("sales_lines_filtered", {
    p: {
      from: `${addDays(day, -1)}T00:00:00Z`,
      to: `${addDays(day, 2)}T00:00:00Z`,
      q: orderNo,
      include_non_sales: true
    }
  });
  if (error) throw new Error(`sales_lines_filtered failed: ${error.message}`);
  return ((data ?? []) as Array<Record<string, number | string | null>>).filter(l => l.order_no === orderNo);
}

const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + (Number(f(x)) || 0), 0);
const r2 = (n: number) => Math.round(n * 100) / 100;

export async function getSaleDetail(channel: "b2c" | "b2b", id: string): Promise<SaleDetail | null> {
  const sb = supabaseAdmin();
  const emails = await getAuthEmailMap();

  if (channel === "b2c") {
    const { data: o, error } = await sb
      .from("orders")
      .select("id, order_no, user_id, address_snapshot, payment_method, payment_status, status, subtotal, discount, delivery_fee, tax, total, razorpay_order_id, razorpay_payment_id, placed_at, created_at")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(`order: ${error.message}`);
    if (!o) return null;
    const soldAt = (o.placed_at ?? o.created_at) as string;

    const [items, snaps, cons, ships, refunds, returns, coupon, facts] = await Promise.all([
      sb.from("order_items").select("id, product_id, name, variant_attributes, seller_id, qty, unit_price, list_price, line_total, commission_pct, fulfilment_status").eq("order_id", id).order("id"),
      sb.from("order_financial_snapshots").select("seller_id, gross, commission, platform_fee, gst_on_fees, shipping, tcs, tds, settlement, posted_at").eq("order_id", id),
      sb.from("order_consignments").select("seller_id, status, delivery_fee").eq("order_id", id),
      sb.from("order_shipments").select("seller_id, awb_code, vendor_waybill, courier_name, status, created_at").eq("order_id", id).neq("status", "cancelled").order("created_at", { ascending: false }),
      sb.from("refunds").select("id, cause, amount, method, status, reference, created_at, processed_at, return_id").eq("order_id", id).order("created_at"),
      sb.from("returns").select("id, status, reason, refund_amount, created_at").eq("order_id", id).order("created_at"),
      sb.from("coupon_redemptions").select("discount, coupons(code)").eq("order_id", id).maybeSingle(),
      factsFor(o.order_no as string, soldAt)
    ]);
    for (const r of [items, snaps, cons, ships, refunds, returns]) if (r.error) throw new Error(r.error.message);

    const lines = (items.data ?? []) as Array<Record<string, unknown>>;
    const sellerIds = Array.from(new Set(lines.map(l => l.seller_id as string).filter(Boolean)));
    const { data: sellers } = sellerIds.length
      ? await sb.from("sellers").select("user_id, business_name").in("user_id", sellerIds)
      : { data: [] as Array<{ user_id: string; business_name: string }> };
    const sellerName = new Map((sellers ?? []).map(s => [s.user_id as string, s.business_name as string]));
    const conBySeller = new Map((cons.data ?? []).map(c => [c.seller_id as string, c]));
    const shipBySeller = new Map<string, Record<string, unknown>>();
    for (const s of ships.data ?? []) if (!shipBySeller.has(s.seller_id as string)) shipBySeller.set(s.seller_id as string, s);

    const listRecorded = lines.length > 0 && lines.every(l => l.list_price != null);
    const listSubtotal = listRecorded ? sum(lines, l => Number(l.list_price) * Number(l.qty)) : null;
    const first = facts[0];
    const snapsArr = (snaps.data ?? []) as Array<Record<string, unknown>>;
    const posted = snapsArr.filter(s => s.posted_at).length;
    const refundSum = sum(facts, l => Number(l.refund));
    const a = (o.address_snapshot ?? null) as Record<string, unknown> | null;
    const couponRow = coupon.data as { discount: number; coupons: { code: string } | { code: string }[] | null } | null;
    const couponCode = couponRow ? (Array.isArray(couponRow.coupons) ? couponRow.coupons[0]?.code : couponRow.coupons?.code) : null;

    return {
      channel,
      id,
      order_no: o.order_no as string,
      sold_at: soldAt,
      order_status: (first?.order_status as string) ?? (o.status as string),
      payment_method: o.payment_method as string,
      payment_status: (first?.payment_status as string) ?? (o.payment_status as string),
      refund_status: (first?.refund_status as string) ?? "none",
      financial_status:
        refundSum > 0 ? "adjusted" : snapsArr.length && posted === snapsArr.length ? "payable" : posted > 0 ? "partially_settled" : "unsettled",
      customer: {
        id: o.user_id as string,
        name: (a?.name as string) ?? null,
        email: emails.get(o.user_id as string) ?? null,
        phone: (a?.phone as string) ?? null,
        address: address(a)
      },
      payment: {
        razorpay_order_id: (o.razorpay_order_id as string) ?? null,
        razorpay_payment_id: (o.razorpay_payment_id as string) ?? null,
        receipt_status: null,
        verified_at: null
      },
      coupon: couponCode ? { code: couponCode, discount: Number(couponRow?.discount ?? 0) } : null,
      lines: lines.map(l => ({
        id: l.id as string,
        product_id: (l.product_id as string) ?? null,
        name: l.name as string,
        variant: (l.variant_attributes as Record<string, string>) ?? null,
        seller_id: (l.seller_id as string) ?? null,
        seller_name: sellerName.get(l.seller_id as string) ?? null,
        qty: Number(l.qty),
        unit_price: Number(l.unit_price),
        list_price: l.list_price == null ? null : Number(l.list_price),
        line_total: Number(l.line_total),
        tier_label: null,
        commission_pct: l.commission_pct == null ? null : Number(l.commission_pct),
        status: (l.fulfilment_status as string) ?? null
      })),
      parcels: snapsArr.map(s => {
        const sid = s.seller_id as string;
        const ship = shipBySeller.get(sid);
        return {
          seller_id: sid,
          seller_name: sellerName.get(sid) ?? null,
          status: (conBySeller.get(sid)?.status as string) ?? null,
          delivery_fee: Number(conBySeller.get(sid)?.delivery_fee ?? 0),
          gross: Number(s.gross),
          commission: Number(s.commission),
          platform_fee: Number(s.platform_fee),
          gst_on_fees: Number(s.gst_on_fees),
          seller_shipping: Number(s.shipping),
          tcs: Number(s.tcs),
          tds: Number(s.tds),
          settlement: Number(s.settlement),
          posted_at: (s.posted_at as string) ?? null,
          awb: ((ship?.vendor_waybill ?? ship?.awb_code) as string) ?? null,
          courier: (ship?.courier_name as string) ?? null
        };
      }),
      refunds: (refunds.data ?? []) as SaleRefund[],
      returns: (returns.data ?? []) as SaleDetail["returns"],
      agent: null,
      money: {
        list_subtotal: listSubtotal,
        product_discount: listSubtotal == null ? null : Math.max(0, listSubtotal - Number(o.subtotal)),
        subtotal: Number(o.subtotal),
        coupon_discount: Number(o.discount),
        merchandise_total: Number(o.subtotal) - Number(o.discount),
        shipping: Number(o.delivery_fee),
        tax: Number(o.tax),
        customer_payable: Number(o.total),
        commission: r2(sum(facts, l => Number(l.commission))),
        commission_reversed: r2(sum(facts, l => Number(l.commission_reversed))),
        seller_earnings: r2(sum(facts, l => Number(l.seller_earnings))),
        earnings_reversed: r2(sum(facts, l => Number(l.earnings_reversed))),
        agent_reward: 0,
        refunds: r2(refundSum),
        net_sales: r2(sum(facts, l => Number(l.gross) - Number(l.discount) - Number(l.refund)))
      }
    };
  }

  const { data: o, error } = await sb
    .from("b2b_orders")
    .select("id, order_no, user_id, address_snapshot, status, subtotal, delivery_fee, tax, total, submitted_at, verified_at, created_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`b2b order: ${error.message}`);
  if (!o) return null;
  const soldAt = (o.submitted_at ?? o.created_at) as string;
  const [items, receipts, coins, ref, facts] = await Promise.all([
    sb.from("b2b_order_items").select("id, product_id, name, seller_id, qty, unit_price, list_price, line_total, tier_label, commission_pct, commission_amount, net_to_seller").eq("order_id", id).order("id"),
    sb.from("b2b_payment_receipts").select("status, uploaded_at, reviewed_at").eq("order_id", id).order("uploaded_at", { ascending: false }),
    sb.from("agent_ledger").select("agent_id, entry_type, status, amount").eq("related_order_id", id),
    sb.from("agent_referrals").select("agent_id").eq("buyer_id", o.user_id as string).maybeSingle(),
    factsFor(o.order_no as string, soldAt)
  ]);
  for (const r of [items, receipts, coins]) if (r.error) throw new Error(r.error.message);
  const lines = (items.data ?? []) as Array<Record<string, unknown>>;
  const sellerIds = Array.from(new Set(lines.map(l => l.seller_id as string).filter(Boolean)));
  const { data: sellers } = sellerIds.length
    ? await sb.from("sellers").select("user_id, business_name").in("user_id", sellerIds)
    : { data: [] as Array<{ user_id: string; business_name: string }> };
  const sellerName = new Map((sellers ?? []).map(s => [s.user_id as string, s.business_name as string]));

  const coinRows = (coins.data ?? []) as Array<{ agent_id: string; entry_type: string; status: string; amount: number }>;
  const agentId = (ref.data?.agent_id as string | undefined) ?? coinRows[0]?.agent_id;
  let agent: SaleDetail["agent"] = null;
  if (agentId) {
    const { data: ag } = await sb.from("agents").select("display_name, referral_code").eq("user_id", agentId).maybeSingle();
    agent = {
      id: agentId,
      name: (ag?.display_name as string) ?? "Agent",
      code: (ag?.referral_code as string) ?? "",
      reward: sum(coinRows.filter(c => c.entry_type === "earn" && c.status !== "rejected"), c => c.amount),
      reversed:
        sum(coinRows.filter(c => c.entry_type === "reversal"), c => -c.amount) +
        sum(coinRows.filter(c => c.entry_type === "earn" && c.status === "rejected"), c => c.amount)
    };
  }
  const listRecorded = lines.length > 0 && lines.every(l => l.list_price != null);
  const listSubtotal = listRecorded ? sum(lines, l => Number(l.list_price) * Number(l.qty)) : null;
  const receipt = (receipts.data ?? [])[0] as { status: string } | undefined;
  const a = (o.address_snapshot ?? null) as Record<string, unknown> | null;
  const first = facts[0];

  return {
    channel,
    id,
    order_no: o.order_no as string,
    sold_at: soldAt,
    order_status: (first?.order_status as string) ?? (o.status as string),
    payment_method: "bank_transfer",
    payment_status: (first?.payment_status as string) ?? "pending",
    refund_status: "none",
    financial_status: null,
    customer: {
      id: o.user_id as string,
      name: (a?.name as string) ?? null,
      email: emails.get(o.user_id as string) ?? null,
      phone: (a?.phone as string) ?? null,
      address: address(a)
    },
    payment: { razorpay_order_id: null, razorpay_payment_id: null, receipt_status: receipt?.status ?? null, verified_at: (o.verified_at as string) ?? null },
    coupon: null,
    lines: lines.map(l => ({
      id: l.id as string,
      product_id: (l.product_id as string) ?? null,
      name: l.name as string,
      variant: null,
      seller_id: (l.seller_id as string) ?? null,
      seller_name: sellerName.get(l.seller_id as string) ?? null,
      qty: Number(l.qty),
      unit_price: Number(l.unit_price),
      list_price: l.list_price == null ? null : Number(l.list_price),
      line_total: Number(l.line_total),
      tier_label: (l.tier_label as string) ?? null,
      commission_pct: l.commission_pct == null ? null : Number(l.commission_pct),
      status: null
    })),
    parcels: sellerIds.map(sid => {
      const ls = lines.filter(l => l.seller_id === sid);
      return {
        seller_id: sid,
        seller_name: sellerName.get(sid) ?? null,
        status: null,
        delivery_fee: 0,
        gross: sum(ls, l => Number(l.line_total)),
        commission: sum(ls, l => Number(l.commission_amount)),
        platform_fee: 0,
        gst_on_fees: 0,
        seller_shipping: 0,
        tcs: 0,
        tds: 0,
        settlement: sum(ls, l => Number(l.net_to_seller)),
        posted_at: null,
        awb: null,
        courier: null
      };
    }),
    refunds: [],
    returns: [],
    agent,
    money: {
      list_subtotal: listSubtotal,
      product_discount: listSubtotal == null ? null : Math.max(0, listSubtotal - Number(o.subtotal)),
      subtotal: Number(o.subtotal),
      coupon_discount: 0,
      merchandise_total: Number(o.subtotal),
      shipping: Number(o.delivery_fee),
      tax: Number(o.tax),
      customer_payable: Number(o.total),
      commission: r2(sum(facts, l => Number(l.commission))),
      commission_reversed: 0,
      seller_earnings: r2(sum(facts, l => Number(l.seller_earnings))),
      earnings_reversed: 0,
      agent_reward: r2(sum(facts, l => Number(l.agent_reward))),
      refunds: 0,
      net_sales: r2(sum(facts, l => Number(l.gross)))
    }
  };
}

// ---------------------------------------------------------------------------
// One seller, one agent
// ---------------------------------------------------------------------------

export type SellerSalesDetail = {
  seller: { id: string; name: string; code: string | null; has_pan: boolean; has_gstin: boolean };
  overview: SalesOverview;
  trend: TrendPoint[];
  monthly: TrendPoint[];
  topProducts: ProductPerformanceRow[];
  categories: CategoryNode[];
  refunds: TransactionRow[];
  wallet: Wallet;
  payouts: Array<{ id: string; net: number; status: string; utr: string | null; paid_at: string | null; created_at: string }>;
};

export async function getSellerSalesDetail(sellerId: string, q: SalesQuery): Promise<SellerSalesDetail | null> {
  const sb = supabaseAdmin();
  const { data: s, error } = await sb
    .from("sellers")
    .select("user_id, business_name, seller_code, pan_number, gst_number")
    .eq("user_id", sellerId)
    .maybeSingle();
  if (error) throw new Error(`seller: ${error.message}`);
  if (!s) return null;
  const sq: SalesQuery = { ...q, filters: { ...q.filters, seller_id: sellerId } };
  // Commission history reads a year back by month, whatever the page's range.
  const yearBack: SalesQuery = { ...sq, fromDate: `${addDays(q.toDate, -330).slice(0, 7)}-01` };
  const [ov, trend, monthly, top, cats, refunds, wallet, payouts] = await Promise.all([
    rpc<Record<string, unknown>>("admin_sales_overview", { p: rpcFilter(sq, sq.filters) }),
    getSalesTrend(sq),
    getSalesTrend(yearBack, {}, "month"),
    listProductPerformance(sq, { limit: 10, offset: 0, sort: "units", dir: "desc" }),
    getCategoryPerformance(sq),
    listSalesTransactions({ ...sq, sort: "sold_at", dir: "desc" }, { extra: { has_refund: true }, limit: 50, offset: 0 }),
    getWallet(sellerId),
    sb.from("payouts").select("id, net, status, utr, paid_at, created_at").eq("seller_id", sellerId).order("created_at", { ascending: false }).limit(20)
  ]);
  if (payouts.error) throw new Error(`payouts: ${payouts.error.message}`);
  return {
    seller: {
      id: sellerId,
      name: (s.business_name as string) || "Unnamed seller",
      code: (s.seller_code as string) ?? null,
      has_pan: !!(s.pan_number as string | null)?.trim(),
      has_gstin: !!(s.gst_number as string | null)?.trim()
    },
    overview: normaliseOverview(ov),
    trend,
    monthly,
    topProducts: top.rows,
    categories: cats,
    refunds: refunds.rows,
    wallet,
    payouts: (payouts.data ?? []) as SellerSalesDetail["payouts"]
  };
}

export type AgentSalesDetail = {
  agent: AgentSalesRow;
  referred: Array<{ buyer_id: string; email: string | null; registered_at: string }>;
  orders: TransactionRow[];
  ledger: Array<{ id: string; entry_type: string; status: string; amount: number; source: string; note: string | null; order_no: string | null; created_at: string }>;
};

export async function getAgentSalesDetail(agentId: string, q: SalesQuery): Promise<AgentSalesDetail | null> {
  const sb = supabaseAdmin();
  const aq: SalesQuery = { ...q, filters: { ...q.filters, channel: "b2b" }, sort: "sold_at", dir: "desc" };
  const [rows, refs, orders, ledger, emails] = await Promise.all([
    listAgentSales(aq, { agent_id: agentId }),
    sb.from("agent_referrals").select("buyer_id, registered_at").eq("agent_id", agentId).order("registered_at", { ascending: false }).limit(200),
    listSalesTransactions(aq, { extra: { agent_id: agentId }, limit: 100, offset: 0 }),
    sb.from("agent_ledger").select("id, entry_type, status, amount, source, note, related_order_id, created_at").eq("agent_id", agentId).order("created_at", { ascending: false }).limit(200),
    getAuthEmailMap()
  ]);
  const agent = rows[0];
  if (!agent) return null;
  if (refs.error) throw new Error(`referrals: ${refs.error.message}`);
  if (ledger.error) throw new Error(`agent ledger: ${ledger.error.message}`);
  const orderIds = Array.from(new Set((ledger.data ?? []).map(l => l.related_order_id as string).filter(Boolean)));
  const { data: nos } = orderIds.length
    ? await sb.from("b2b_orders").select("id, order_no").in("id", orderIds)
    : { data: [] as Array<{ id: string; order_no: string }> };
  const noById = new Map((nos ?? []).map(n => [n.id as string, n.order_no as string]));
  return {
    agent,
    referred: (refs.data ?? []).map(r => ({ buyer_id: r.buyer_id as string, email: emails.get(r.buyer_id as string) ?? null, registered_at: r.registered_at as string })),
    orders: orders.rows,
    ledger: (ledger.data ?? []).map(l => ({
      id: l.id as string,
      entry_type: l.entry_type as string,
      status: l.status as string,
      amount: Number(l.amount),
      source: l.source as string,
      note: (l.note as string) ?? null,
      order_no: noById.get(l.related_order_id as string) ?? null,
      created_at: l.created_at as string
    }))
  };
}
