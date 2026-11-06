import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getLineGstRates, parcelGst } from "@/features/orders/gst-rates";
import { variantSummary } from "@/lib/format";
import { liveIdentity } from "./profile";
import { listSellerOrdersFiltered } from "./server";
import { effectiveStatus, parcelMoney } from "@/features/shipping/consignments";
import type { OrderFilter, SellerOrderStatus } from "./types";

/**
 * Shipping labels for the seller's own parcels — the paper that goes ON the box.
 *
 * Distinct from the seller invoice (features/seller/salesMasterSheet.ts), which
 * is the tax document that goes IN it. A label answers a different question:
 * where does this parcel go, what is inside it, and how much does the courier
 * collect. Sellers print these in BULK — a day's orders in one pass — so the
 * whole module is built around "give me N orders", never one at a time.
 */

/**
 * Whether the consignee's phone prints on the label.
 *
 * The seller surface otherwise withholds buyer phone and email on purpose (see
 * the note on SellerSaleRow). A shipping label is the one deliberate exception:
 * every Indian courier requires a callable consignee number on the parcel, and
 * a label without one gets returned to origin as undeliverable. Flip this to
 * false to withhold it — nothing else needs to change.
 */
export const LABEL_SHOWS_BUYER_PHONE = true;

/** Printing more than this in one pass makes the browser print dialog crawl. */
export const MAX_LABELS_PER_SHEET = 100;

/** Statuses a parcel can legitimately be labelled for. A cancelled order has no parcel. */
const LABELLABLE: SellerOrderStatus[] = ["placed", "confirmed", "packed", "shipped", "delivered"];

export type LabelAddress = {
  name: string | null;
  phone: string | null;
  line1: string | null;
  line2: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
};

export type LabelOrigin = {
  business_name: string;
  seller_code: string | null;
  gstin: string | null;
  line1: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
};

export type LabelLine = {
  id: string;
  product_name: string;
  /** `Size: M · Color: Navy`, or null when the listing has no variants. */
  variant: string | null;
  sku: string | null;
  hsn_code: string | null;
  qty: number;
  unit_price: number;
  line_total: number;
};

/**
 * The money block, scoped to THIS seller's lines.
 *
 * A multi-seller order ships as several parcels, so a label must never print
 * the whole order's total — that would both overstate the COD collection for
 * this parcel and leak another seller's revenue. Delivery and any coupon
 * discount are therefore apportioned pro-rata by line value, and `apportioned`
 * records that it happened so the label can say so. For the ordinary
 * single-seller order the shares are the order's own locked numbers and the
 * total matches `orders.total` to the rupee.
 */
export type LabelMoney = {
  subtotal: number;
  discount: number;
  taxable_value: number;
  /** GST already contained in the price — extracted, never added on top. */
  tax: number;
  delivery_fee: number;
  total: number;
  /** What the courier collects at the door. 0 on a prepaid parcel. */
  amount_to_collect: number;
  prepaid: boolean;
  apportioned: boolean;
};

export type SellerShippingLabel = {
  order_id: string;
  order_no: string;
  placed_at: string;
  status: SellerOrderStatus;
  payment_method: "razorpay" | "cod";
  ship_to: LabelAddress;
  origin: LabelOrigin;
  items: LabelLine[];
  /** Total pieces in the parcel — what the packer counts against. */
  units: number;
  money: LabelMoney;
  /** Summed from the listings' declared package data; null when none declared it. */
  parcel: { weight_kg: number; length_cm: number; width_cm: number; height_cm: number } | null;
};

/** One row of the pick list: how many of a thing to pull across the whole batch. */
export type LabelPickRow = {
  key: string;
  product_name: string;
  variant: string | null;
  sku: string | null;
  qty: number;
  orders: number;
};

export type LabelSheet = {
  labels: SellerShippingLabel[];
  pick_list: LabelPickRow[];
  /** True when the request matched more orders than MAX_LABELS_PER_SHEET. */
  truncated: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type LabelRequest = {
  /**
   * Explicit selection from the Orders page. When present — even as an empty or
   * all-malformed list — it is authoritative and `filter` is not consulted:
   * a truncated `?ids=` in the address bar must print nothing, never silently
   * fall back to labelling the seller's entire order book.
   */
  orderIds?: string[];
  /** Used only when `orderIds` is absent: every order the filters match. */
  filter?: Omit<OrderFilter, "page">;
};

/**
 * Build print-ready labels for a seller's orders.
 *
 * Scoped throughout by `seller_id` on order_items, so an order id the seller
 * does not have a line in simply yields nothing — there is no path to another
 * seller's consignee data even with a guessed id.
 */
export async function getSellerShippingLabels(sellerId: string, req: LabelRequest): Promise<LabelSheet> {
  const requested = await resolveOrderIds(sellerId, req);
  const truncated = requested.length > MAX_LABELS_PER_SHEET;
  const orderIds = requested.slice(0, MAX_LABELS_PER_SHEET);
  if (orderIds.length === 0) return { labels: [], pick_list: [], truncated: false };

  const sb = await supabaseServer();

  type OrderRow = {
    id: string;
    order_no: string;
    status: SellerOrderStatus;
    placed_at: string;
    payment_method: "razorpay" | "cod";
    subtotal: number;
    discount: number;
    delivery_fee: number;
    address_snapshot: (LabelAddress & { name?: string; phone?: string }) | null;
  };
  type ItemRow = {
    id: string;
    order_id: string;
    product_id: string | null;
    name: string;
    qty: number;
    unit_price: number;
    line_total: number;
    variant_attributes: Record<string, string> | null;
    fulfilment_status: string;
    order: OrderRow | OrderRow[];
  };

  const { data, error } = await sb
    .from("order_items")
    .select(`
      id, order_id, product_id, name, qty, unit_price, line_total, variant_attributes, fulfilment_status,
      order:orders!inner(
        id, order_no, status, placed_at, payment_method,
        subtotal, discount, delivery_fee, address_snapshot
      )
    `)
    .eq("seller_id", sellerId)
    .in("order_id", orderIds)
    // This seller's parcel status (067); the order must be paid and live.
    .in("fulfilment_status", LABELLABLE)
    .not("orders.status", "in", "(pending_payment,cancelled,rejected)");
  if (error) throw error;

  const rows = (data ?? []) as unknown as ItemRow[];
  if (rows.length === 0) return { labels: [], pick_list: [], truncated };

  const [catalog, origin, money, gstRates] = await Promise.all([
    getCatalogDetails(rows.map(r => r.product_id)),
    getSellerOrigin(sellerId),
    parcelMoney([...new Set(rows.map(r => r.order_id))], sellerId),
    // Each line's own GST rate (migration 103).
    getLineGstRates(rows.map(r => r.id))
  ]);

  // Group this seller's lines by order — one label per order, however many of
  // the seller's items it contains.
  const byOrder = new Map<string, { order: OrderRow; items: ItemRow[] }>();
  for (const r of rows) {
    const order = Array.isArray(r.order) ? r.order[0] : r.order;
    if (!order) continue;
    const group = byOrder.get(order.id);
    if (group) group.items.push(r);
    else byOrder.set(order.id, { order, items: [r] });
  }

  const labels: SellerShippingLabel[] = [];
  for (const { order, items } of byOrder.values()) {
    const lines: LabelLine[] = items.map(it => {
      const product = it.product_id ? catalog.get(it.product_id) : undefined;
      return {
        id: it.id,
        product_name: it.name,
        variant: variantSummary(it.variant_attributes),
        sku: product?.sku ?? null,
        hsn_code: product?.hsn_code ?? null,
        qty: it.qty,
        unit_price: it.unit_price,
        line_total: it.line_total
      };
    });

    const subtotal = lines.reduce((s, l) => s + l.line_total, 0);
    const orderSubtotal = order.subtotal > 0 ? order.subtotal : subtotal;
    const apportioned = subtotal < orderSubtotal;

    // This parcel's own delivery charge and its share of the discount — the
    // same split the courier booking collects on (features/shipping/consignments.ts).
    const parcel = money.get(order.id);
    const discount = parcel?.discount ?? 0;
    const delivery_fee = parcel?.delivery_fee ?? 0;
    const afterDiscount = Math.max(0, subtotal - discount);
    const tax = parcelGst(items, gstRates, discount);
    const total = afterDiscount + delivery_fee;
    const prepaid = order.payment_method !== "cod";

    const a = order.address_snapshot;
    labels.push({
      order_id: order.id,
      order_no: order.order_no,
      placed_at: order.placed_at,
      status: effectiveStatus(order.status, items[0]?.fulfilment_status),
      payment_method: order.payment_method,
      ship_to: {
        name: a?.name ?? null,
        phone: LABEL_SHOWS_BUYER_PHONE ? a?.phone ?? null : null,
        line1: a?.line1 ?? null,
        line2: a?.line2 ?? null,
        city: a?.city ?? null,
        state: a?.state ?? null,
        pincode: a?.pincode ?? null
      },
      origin,
      items: lines,
      units: lines.reduce((s, l) => s + l.qty, 0),
      money: {
        subtotal,
        discount,
        taxable_value: afterDiscount - tax,
        tax,
        delivery_fee,
        total,
        amount_to_collect: prepaid ? 0 : total,
        prepaid,
        apportioned
      },
      parcel: parcelFor(items, catalog)
    });
  }

  labels.sort((a, b) => (a.placed_at < b.placed_at ? 1 : -1));
  return { labels, pick_list: buildPickList(labels), truncated };
}

/** The orders to label: an explicit selection, or everything the filters match. */
async function resolveOrderIds(sellerId: string, req: LabelRequest): Promise<string[]> {
  if (req.orderIds) return Array.from(new Set(req.orderIds.filter(id => UUID.test(id))));

  const orders = await listSellerOrdersFiltered(sellerId, req.filter ?? {});
  return orders.filter(o => o.status !== "cancelled").map(o => o.order_id);
}

type CatalogDetail = {
  sku: string | null;
  hsn_code: string | null;
  package_weight_kg: number | null;
  package_length_cm: number | null;
  package_width_cm: number | null;
  package_height_cm: number | null;
};

/**
 * SKU / HSN / package data live on `products`, not on the order_items snapshot,
 * so they are fetched alongside rather than joined — the same shape the seller
 * invoice uses for HSN.
 */
async function getCatalogDetails(productIds: Array<string | null>): Promise<Map<string, CatalogDetail>> {
  const ids = Array.from(new Set(productIds.filter((x): x is string => !!x)));
  if (ids.length === 0) return new Map();

  const sb = await supabaseServer();
  const { data } = await sb
    .from("products")
    .select("id, sku, hsn_code, package_weight_kg, package_length_cm, package_width_cm, package_height_cm")
    .in("id", ids);

  const map = new Map<string, CatalogDetail>();
  for (const p of (data ?? []) as Array<CatalogDetail & { id: string }>) {
    map.set(p.id, {
      sku: p.sku ?? null,
      hsn_code: p.hsn_code ?? null,
      package_weight_kg: p.package_weight_kg ?? null,
      package_length_cm: p.package_length_cm ?? null,
      package_width_cm: p.package_width_cm ?? null,
      package_height_cm: p.package_height_cm ?? null
    });
  }
  return map;
}

/** The seller's own identity and pickup address — the "from" half of the label. */
async function getSellerOrigin(sellerId: string): Promise<LabelOrigin> {
  const sb = await supabaseServer();
  const [{ data: seller }, { data: app }] = await Promise.all([
    sb
      .from("sellers")
      .select("business_name, seller_code, gst_number, pickup_line1, pickup_city, pickup_state, pickup_pincode")
      .eq("user_id", sellerId)
      .maybeSingle(),
    sb
      .from("seller_applications")
      .select("gst_number, pickup_address")
      .eq("user_id", sellerId)
      .order("reviewed_at", { ascending: false })
      .limit(1)
      .maybeSingle()
  ]);

  const applied = (app?.pickup_address ?? null) as Record<string, string> | null;
  const live = seller as {
    seller_code?: string | null;
    pickup_line1?: string | null;
    pickup_city?: string | null;
    pickup_state?: string | null;
    pickup_pincode?: string | null;
  } | null;
  // The "from" address is the live pickup location (migration 064), the same
  // origin the courier was quoted from, so the label and the quote can never
  // name two different places. The application is only the fallback for a
  // seller row that has none.
  const pickup = live?.pickup_pincode
    ? { line1: live.pickup_line1, city: live.pickup_city, state: live.pickup_state, pincode: live.pickup_pincode }
    : applied;
  // Name and GSTIN come from the live seller record so an admin-verified change
  // (migration 061) reaches the next label printed, falling back to the
  // application for sellers who have never changed either.
  const identity = liveIdentity(seller, app);
  return {
    business_name: identity.business_name || "Seller",
    seller_code: live?.seller_code ?? null,
    gstin: identity.gst_number,
    line1: pickup?.line1 ?? null,
    city: pickup?.city ?? null,
    state: pickup?.state ?? null,
    pincode: pickup?.pincode ?? null
  };
}

/**
 * Declared parcel weight and size for one label.
 *
 * Weight adds up across every piece; dimensions take the largest single
 * listing's box, since a mixed parcel goes in at least the biggest carton
 * involved. It is an estimate from what the seller declared per listing, not a
 * weighbridge reading — the label prints it as such. Null when no line on the
 * order declared package data at all (listings predating migration 056).
 */
function parcelFor(
  items: Array<{ product_id: string | null; qty: number }>,
  catalog: Map<string, CatalogDetail>
): SellerShippingLabel["parcel"] {
  let weight = 0;
  let length = 0;
  let width = 0;
  let height = 0;
  let known = false;

  for (const it of items) {
    const p = it.product_id ? catalog.get(it.product_id) : undefined;
    if (!p || p.package_weight_kg == null) continue;
    known = true;
    weight += p.package_weight_kg * it.qty;
    length = Math.max(length, p.package_length_cm ?? 0);
    width = Math.max(width, p.package_width_cm ?? 0);
    height = Math.max(height, p.package_height_cm ?? 0);
  }

  if (!known) return null;
  return {
    weight_kg: Math.round(weight * 1000) / 1000,
    length_cm: length,
    width_cm: width,
    height_cm: height
  };
}

/**
 * Aggregate the whole batch into "pull this many of that".
 *
 * The reason a seller prints labels in bulk is to pack in bulk: 40 labels for
 * one product means one trip to the shelf for 40 pieces, not 40 trips. Keyed by
 * product + variant, because Size M and Size L are different shelves.
 */
function buildPickList(labels: SellerShippingLabel[]): LabelPickRow[] {
  const rows = new Map<string, LabelPickRow & { orderIds: Set<string> }>();
  for (const label of labels) {
    for (const line of label.items) {
      const key = `${line.sku ?? line.product_name}|${line.variant ?? ""}`;
      const existing = rows.get(key);
      if (existing) {
        existing.qty += line.qty;
        existing.orderIds.add(label.order_id);
      } else {
        rows.set(key, {
          key,
          product_name: line.product_name,
          variant: line.variant,
          sku: line.sku,
          qty: line.qty,
          orders: 0,
          orderIds: new Set([label.order_id])
        });
      }
    }
  }

  return Array.from(rows.values())
    .map(({ orderIds, ...row }) => ({ ...row, orders: orderIds.size }))
    .sort((a, b) => b.qty - a.qty || a.product_name.localeCompare(b.product_name));
}
