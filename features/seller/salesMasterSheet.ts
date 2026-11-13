import "server-only";
import { snapshotGstin } from "@/lib/gst/buyer-gstin";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { resolveSalesDateRange, type SaleChannel, type SalesDateRangePreset } from "@/features/admin/server/salesMasterSheet";
import { getLineHsn, getParcelDocuments, type ParcelDocument, type SupplierSnapshot } from "@/features/orders/documents";
import { parcelMoney } from "@/features/shipping/consignments";
import type { ConsignmentMoney } from "@/lib/shipment-booking";

export type { SaleChannel, SalesDateRangePreset };
export { resolveSalesDateRange };

// This seller's own sold line items — the seller-scoped counterpart to the
// admin Sales master sheet. Deliberately carries LESS customer data than the
// admin version: name + shipping address only, never email or phone — a
// seller needs to know who/where to ship to, nothing more.
export type SellerSaleRow = {
  id: string; // order_item id — unique per row
  order_id: string;
  order_no: string;
  sold_at: string;
  channel: SaleChannel;
  product_id: string | null;
  product_name: string;
  product_image: string | null;
  product_condition: "new" | "refurbished";
  qty: number;
  unit_price: number;
  billing_price: number; // line_total
  platform_charge: number; // commission_amount snapshot at checkout
  /**
   * B2C: this line's share of the parcel's settlement (083) — commission,
   * fees, delivery the seller pays, TCS and TDS all taken off; 0 for a line a
   * refunded return took back (110). Before a settlement exists, and for B2B,
   * the checkout stamp (price − platform charge).
   */
  net_to_seller: number;
  customer_name: string | null;
  shipping_address: SellerShippingAddress | null;
};

export type SellerShippingAddress = {
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  pincode?: string;
};

const B2B_PAID_STATUSES = ["payment_verified", "confirmed", "packed", "shipped", "delivered"];
const ROW_LIMIT = 5000;

export type SellerSalesFilter = {
  from?: string | null;
  to?: string | null;
  channel?: SaleChannel | "all";
  q?: string;
};

type ParcelSettlementRow = { settlement: number; gross: number; lines: Array<{ order_item_id?: string }> };

/** The seller's settlement snapshot per order (083), for "Net to you". */
async function parcelSettlements(sellerId: string, orderIds: string[]): Promise<Map<string, ParcelSettlementRow>> {
  const out = new Map<string, ParcelSettlementRow>();
  for (let i = 0; i < orderIds.length; i += 200) {
    const { data, error } = await supabaseAdmin()
      .from("order_financial_snapshots")
      .select("order_id, settlement, gross, lines")
      .eq("seller_id", sellerId)
      .in("order_id", orderIds.slice(i, i + 200));
    if (error) {
      console.error("[seller-sales] settlement read failed:", error.message);
      return out;
    }
    for (const r of (data ?? []) as Array<{ order_id: string; settlement: number | string; gross: number | string; lines: unknown }>) {
      out.set(r.order_id, {
        settlement: Number(r.settlement),
        gross: Number(r.gross),
        lines: Array.isArray(r.lines) ? (r.lines as Array<{ order_item_id?: string }>) : []
      });
    }
  }
  return out;
}

/**
 * One line's share of its parcel's settlement, by value. A settlement whose
 * lines carry their order-line ids (111) and lacks this one: a refunded return
 * took it back, so it earns nothing. Null when there is no settlement to read.
 */
function lineSettlement(s: ParcelSettlementRow | undefined, lineId: string, lineTotal: number): number | null {
  if (!s) return null;
  const keyed = s.lines.some(l => l && typeof l === "object" && "order_item_id" in l);
  if (keyed && !s.lines.some(l => l.order_item_id === lineId)) return 0;
  if (!(s.gross > 0)) return keyed ? 0 : null;
  return Math.round(((s.settlement * lineTotal) / s.gross) * 100) / 100;
}

export async function getSellerSalesMasterSheet(sellerId: string, opts: SellerSalesFilter = {}): Promise<SellerSaleRow[]> {
  const sb = await supabaseServer();
  const { from, to, channel = "all" } = opts;
  const wantB2C = channel === "all" || channel === "b2c";
  const wantB2B = channel === "all" || channel === "b2b";

  type Address = SellerShippingAddress & { name?: string };
  type B2CItemRow = {
    id: string;
    order_id: string;
    product_id: string | null;
    name: string;
    image: string | null;
    condition: "new" | "refurbished";
    qty: number;
    unit_price: number;
    line_total: number;
    commission_amount: number | null;
    net_to_seller: number | null;
    order: { order_no: string; placed_at: string; address_snapshot: Address | null } | { order_no: string; placed_at: string; address_snapshot: Address | null }[];
  };

  const rows: SellerSaleRow[] = [];

  if (wantB2C) {
    let q = sb
      .from("order_items")
      .select(
        "id, order_id, product_id, name, image, condition, qty, unit_price, line_total, commission_amount, net_to_seller, order:orders!inner(order_no, placed_at, payment_status, address_snapshot)"
      )
      .eq("seller_id", sellerId)
      .eq("order.payment_status", "paid")
      .order("placed_at", { referencedTable: "orders", ascending: false })
      .limit(ROW_LIMIT);
    if (from) q = q.gte("order.placed_at", from);
    if (to) q = q.lte("order.placed_at", to);
    const { data, error } = await q;
    if (error) throw error;

    const items = (data ?? []) as unknown as B2CItemRow[];
    const settlements = await parcelSettlements(sellerId, [...new Set(items.map(i => i.order_id))]);
    for (const it of items) {
      const order = Array.isArray(it.order) ? it.order[0] : it.order;
      if (!order) continue;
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
        qty: it.qty,
        unit_price: it.unit_price,
        billing_price: it.line_total,
        platform_charge: it.commission_amount ?? 0,
        net_to_seller: lineSettlement(settlements.get(it.order_id), it.id, it.line_total) ?? it.net_to_seller ?? it.line_total,
        customer_name: order.address_snapshot?.name ?? null,
        shipping_address: order.address_snapshot ?? null
      });
    }
  }

  if (wantB2B) {
    type B2BItemRow = {
      id: string;
      order_id: string;
      product_id: string | null;
      name: string;
      image: string | null;
      condition: "new" | "refurbished";
      qty: number;
      unit_price: number;
      line_total: number;
      commission_amount: number | null;
      net_to_seller: number | null;
      order: { order_no: string; submitted_at: string | null; created_at: string; address_snapshot: Address | null }
           | { order_no: string; submitted_at: string | null; created_at: string; address_snapshot: Address | null }[];
    };

    const { data, error } = await sb
      .from("b2b_order_items")
      .select(
        "id, order_id, product_id, name, image, condition, qty, unit_price, line_total, commission_amount, net_to_seller, order:b2b_orders!inner(order_no, submitted_at, created_at, status, address_snapshot)"
      )
      .eq("seller_id", sellerId)
      .in("order.status", B2B_PAID_STATUSES)
      .limit(ROW_LIMIT);
    if (error) throw error;

    for (const it of (data ?? []) as unknown as B2BItemRow[]) {
      const order = Array.isArray(it.order) ? it.order[0] : it.order;
      if (!order) continue;
      const sold_at = order.submitted_at ?? order.created_at;
      if (from && sold_at < from) continue;
      if (to && sold_at > to) continue;
      rows.push({
        id: it.id,
        order_id: it.order_id,
        order_no: order.order_no,
        sold_at,
        channel: "b2b",
        product_id: it.product_id,
        product_name: it.name,
        product_image: it.image,
        product_condition: it.condition,
        qty: it.qty,
        unit_price: it.unit_price,
        billing_price: it.line_total,
        platform_charge: it.commission_amount ?? 0,
        net_to_seller: it.net_to_seller ?? it.line_total,
        customer_name: order.address_snapshot?.name ?? null,
        shipping_address: order.address_snapshot ?? null
      });
    }
  }

  rows.sort((a, b) => (a.sold_at < b.sold_at ? 1 : -1));

  const term = opts.q?.trim().toLowerCase();
  if (!term) return rows;
  return rows.filter(
    r =>
      r.product_name.toLowerCase().includes(term) ||
      r.order_no.toLowerCase().includes(term) ||
      r.customer_name?.toLowerCase().includes(term)
  );
}

// ----------- Seller-scoped invoice ---------------------------------------
// One order's worth of THIS seller's lines only — never another seller's
// items/prices from a multi-seller order, and never the buyer's email/phone.

export type SellerInvoiceLine = {
  product_id: string | null;
  name: string;
  condition: "new" | "refurbished";
  hsn_code: string | null;
  qty: number;
  unit_price: number;
  line_total: number;
  /** The GST rate frozen on the line (migration 103); null before it, and for B2B. */
  gst_rate_pct: number | null;
};

export type SellerInvoiceOrder = {
  order_id: string;
  order_no: string;
  sold_at: string;
  channel: SaleChannel;
  customer_name: string | null;
  shipping_address: SellerShippingAddress | null;
  seller_gstin: string | null;
  items: SellerInvoiceLine[];
  subtotal: number;
  /** This parcel's share of the order's coupon (B2C), as the customer's invoice applies it. */
  discount: number;
  platform_charge: number;
  net_to_seller: number;
  /**
   * B2C: the parcel's settlement as the ledger will post it (migration 083's
   * snapshot) — commission, fees, delivery the seller pays, TCS and TDS all
   * taken off. Null for B2B, and before a snapshot exists.
   */
  settlement: SellerParcelSettlement | null;
  /** The seller's own invoice number for this parcel (migration 106); null until accepted, and for B2B. */
  invoice_no: string | null;
  invoice_date: string | null;
  parcel_status: string | null;
  /** The supplier block frozen with invoice_no (107); null until accepted, and for B2B. */
  supplier: SupplierSnapshot | null;
  /** B2B: the buyer's GSTIN as it was when the order was placed (107). */
  buyer_gstin: string | null;
  /** B2C: the registered business name given with the GSTIN at checkout. */
  buyer_business_name: string | null;
};

export type SellerParcelSettlement = {
  commission: number;
  platform_fee: number;
  gst_on_fees: number;
  shipping: number;
  tcs: number;
  tds: number;
  settlement: number;
  /** When it reached the seller's balance; null while pending or on hold. */
  posted_at: string | null;
};

/** One parcel's settlement snapshot, read for the seller who owns it. */
async function parcelSettlement(orderId: string, sellerId: string): Promise<SellerParcelSettlement | null> {
  const { data, error } = await supabaseAdmin()
    .from("order_financial_snapshots")
    .select("commission, platform_fee, gst_on_fees, shipping, tcs, tds, settlement, posted_at")
    .eq("order_id", orderId)
    .eq("seller_id", sellerId)
    .maybeSingle();
  if (error || !data) return null;
  const n = (v: unknown) => Number(v ?? 0);
  const r = data as Record<string, unknown>;
  return {
    commission: n(r.commission),
    platform_fee: n(r.platform_fee),
    gst_on_fees: n(r.gst_on_fees),
    shipping: n(r.shipping),
    tcs: n(r.tcs),
    tds: n(r.tds),
    settlement: n(r.settlement),
    posted_at: (r.posted_at as string | null) ?? null
  };
}

export async function getSellerInvoiceOrder(
  sellerId: string,
  orderId: string,
  channel: SaleChannel
): Promise<SellerInvoiceOrder | null> {
  const sb = await supabaseServer();
  type Address = SellerShippingAddress & { name?: string };

  const table = channel === "b2c" ? "order_items" : "b2b_order_items";
  const orderTable = channel === "b2c" ? "orders" : "b2b_orders";
  const dateCol = channel === "b2c" ? "placed_at" : "submitted_at, created_at";

  const { data: items, error } = await sb
    .from(table)
    .select(`id, product_id, name, condition, qty, unit_price, line_total, commission_amount, net_to_seller, order:${orderTable}!inner(order_no, ${dateCol}, address_snapshot)`)
    .eq("seller_id", sellerId)
    .eq("order_id", orderId);
  if (error) throw error;

  type Row = {
    id: string;
    product_id: string | null;
    name: string;
    condition: "new" | "refurbished";
    qty: number;
    unit_price: number;
    line_total: number;
    commission_amount: number | null;
    net_to_seller: number | null;
    order: Record<string, unknown> | Record<string, unknown>[];
  };
  const rows = (items ?? []) as unknown as Row[];
  if (rows.length === 0) return null;

  const order = Array.isArray(rows[0].order) ? rows[0].order[0] : rows[0].order;
  if (!order) return null;
  const orderNo = order.order_no as string;
  const addressSnapshot = (order.address_snapshot as Address | null) ?? null;
  const sold_at = channel === "b2c" ? (order.placed_at as string) : ((order.submitted_at as string | null) ?? (order.created_at as string));

  // B2C: the HSN frozen on the line (106). B2B lines have no such column and
  // keep reading the listing, as before.
  const productIds = rows.map(r => r.product_id).filter((x): x is string => !!x);
  const { data: products } = channel === "b2b" && productIds.length > 0
    ? await sb.from("products").select("id, hsn_code").in("id", productIds)
    : { data: [] as Array<{ id: string; hsn_code: string | null }> };
  const hsnByProduct = new Map((products ?? []).map(p => [p.id, p.hsn_code]));
  const [lineHsn, parcels, money, settlement] =
    channel === "b2c"
      ? await Promise.all([
          getLineHsn(rows),
          getParcelDocuments(orderId, sellerId),
          parcelMoney([orderId], sellerId),
          parcelSettlement(orderId, sellerId)
        ])
      : [new Map<string, string | null>(), new Map<string, ParcelDocument>(), new Map<string, ConsignmentMoney>(), null];
  const parcel = parcels.get(sellerId);

  // B2B: the buyer's GSTIN frozen on the order (107) — this seller's lines in
  // it were just found above. A separate read, so the invoice still renders on
  // a database without the column.
  let buyerGstin: string | null = null;
  // B2C: a customer who asked for a GST invoice at checkout — their GSTIN is in
  // the order's address snapshot, frozen with it (lib/gst/buyer-gstin.ts).
  if (channel === "b2c") buyerGstin = snapshotGstin(addressSnapshot);
  if (channel === "b2b") {
    const { data: b2b, error: b2bErr } = await sb.from("b2b_orders").select("buyer_gstin").eq("id", orderId).maybeSingle();
    if (!b2bErr) buyerGstin = ((b2b as { buyer_gstin: string | null } | null)?.buyer_gstin ?? null) || null;
  }

  // GSTIN comes from the live seller record first so an admin-verified change
  // (migration 061) appears on the next invoice; the approved application is
  // the fallback for sellers who have never changed it.
  const [{ data: seller }, { data: app }] = await Promise.all([
    sb.from("sellers").select("gst_number").eq("user_id", sellerId).maybeSingle(),
    sb
      .from("seller_applications")
      .select("gst_number")
      .eq("user_id", sellerId)
      .order("reviewed_at", { ascending: false })
      .limit(1)
      .maybeSingle()
  ]);

  // Each B2C line's frozen GST rate (103). A separate read, so the invoice still
  // renders on a database without the column (every line then reads as 18%).
  const rateById = new Map<string, number | null>();
  if (channel === "b2c") {
    const { data: rates, error: ratesErr } = await sb
      .from("order_items")
      .select("id, gst_rate_pct")
      .in("id", rows.map(r => r.id));
    if (!ratesErr) {
      for (const r of (rates ?? []) as { id: string; gst_rate_pct: number | string | null }[]) {
        rateById.set(r.id, r.gst_rate_pct === null ? null : Number(r.gst_rate_pct));
      }
    }
  }

  const items_out: SellerInvoiceLine[] = rows.map(r => ({
    product_id: r.product_id,
    name: r.name,
    condition: r.condition,
    hsn_code: channel === "b2c" ? lineHsn.get(r.id) ?? null : r.product_id ? hsnByProduct.get(r.product_id) ?? null : null,
    qty: r.qty,
    unit_price: r.unit_price,
    line_total: r.line_total,
    gst_rate_pct: rateById.get(r.id) ?? null
  }));

  return {
    order_id: orderId,
    order_no: orderNo,
    sold_at,
    channel,
    customer_name: addressSnapshot?.name ?? null,
    shipping_address: addressSnapshot,
    seller_gstin: seller?.gst_number ?? app?.gst_number ?? null,
    items: items_out,
    subtotal: rows.reduce((s, r) => s + r.line_total, 0),
    discount: money.get(orderId)?.discount ?? 0,
    platform_charge: rows.reduce((s, r) => s + (r.commission_amount ?? 0), 0),
    net_to_seller: rows.reduce((s, r) => s + (r.net_to_seller ?? r.line_total), 0),
    settlement,
    invoice_no: parcel?.invoice_no ?? null,
    invoice_date: parcel?.invoice_date ?? null,
    parcel_status: parcel?.status ?? null,
    supplier: parcel?.supplier ?? null,
    buyer_gstin: buyerGstin,
    buyer_business_name:
      channel === "b2c" && buyerGstin
        ? String((addressSnapshot as { business_name?: unknown } | null)?.business_name ?? "").trim() || null
        : null
  };
}
