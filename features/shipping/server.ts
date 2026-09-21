import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getCourierRates, type RateQuote } from "@/lib/ekart";
import { deriveShipmentSize, type ShipmentLine } from "@/lib/shipment-size";

/**
 * What an order costs to ship, next to what the customer paid for it.
 *
 * An order is quoted as one shipment PER SELLER, not one shipment overall.
 * That is not a refinement — it is what the order physically is. Items from two
 * sellers leave two different pincodes in two different boxes and are billed as
 * two consignments, and courier rate, ETA and even serviceability all turn on
 * the origin (migration 064). Quoting a multi-seller order from a single origin
 * produces a number that matches no invoice anyone will ever receive.
 *
 * `orders.delivery_fee` is what the customer paid: since migration 067, each
 * parcel's courier rate as quoted at checkout (features/shipping/pricing.ts),
 * or a flat fee where no rate could be had. The couriers bill on the actual
 * booking. The gap between the two — rates moving, a heavier box, seller-paid
 * or coupon-waived parcels — is the platform's delivery margin, and surfacing
 * it is the reason this module exists.
 */

export type ShipmentFailure =
  | "package_not_stated"
  | "no_pickup_location"
  | "not_serviceable"
  | "not_configured"
  | "lookup_failed"
  | "invalid_pincode";

/** One seller's parcel within an order. */
export type ShipmentQuote = {
  seller_id: string;
  seller_name: string;
  /** Origin this was quoted from — the seller's own pickup pincode. */
  pickup_pincode: string | null;
  cost: number;
  courier: string;
  etd: string | null;
  etd_days: number | null;
  weight_kg: number;
  dimensions: { length_cm: number; width_cm: number; height_cm: number } | null;
  /** False when the box was inferred from several items rather than measured. */
  exact: boolean;
  /** Set when THIS shipment could not be quoted; the rest of the order still can be. */
  error?: ShipmentFailure;
  /** Products missing package data, when that is the reason. */
  missing?: string[];
};

export type ShippingQuoteView = {
  shipments: ShipmentQuote[];
  /** Sum of the shipments that quoted successfully. */
  cost: number;
  /** What the customer was charged for delivery, for the whole order. */
  charged: number;
  /** charged minus cost. Negative means the order lost money on delivery. */
  margin: number;
  /** True only when every shipment quoted. A partial total understates cost. */
  complete: boolean;
  quoted_at: string | null;
};

export type ShippingQuoteResult =
  | { ok: true; view: ShippingQuoteView }
  | { ok: false; reason: "not_found" | "no_address" };

/** What gets stored in orders.shipping_quote. Self-describing when read back later. */
export type StoredShippingQuote = {
  shipments: ShipmentQuote[];
  total_cost: number;
  complete: boolean;
};

type OrderRow = {
  id: string;
  delivery_fee: number;
  address_snapshot: { pincode?: string } | null;
  payment_method: string | null;
  shipping_quote: StoredShippingQuote | null;
  shipping_quoted_at: string | null;
};

export async function getOrderShippingQuote(
  orderId: string,
  opts: { refresh?: boolean } = {}
): Promise<ShippingQuoteResult> {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("orders")
    .select("id, delivery_fee, address_snapshot, payment_method, shipping_quote, shipping_quoted_at")
    .eq("id", orderId)
    .maybeSingle();
  if (!data) return { ok: false, reason: "not_found" };
  const order = data as unknown as OrderRow;

  // Serve the cache unless asked not to. A stored quote is the price that was
  // true when the order shipped, which is usually the number wanted.
  if (!opts.refresh && order.shipping_quote?.shipments) {
    return { ok: true, view: toView(order.shipping_quote, order) };
  }

  const pincode = order.address_snapshot?.pincode?.toString().trim() ?? "";
  if (!pincode) return { ok: false, reason: "no_address" };

  const groups = await shipmentGroupsFor(orderId);
  const cod = order.payment_method === "cod";
  // Quoted in parallel: a three-seller order is three independent round-trips,
  // and running them in series would triple the page's wait for no benefit.
  const shipments = await Promise.all(groups.map(g => quoteGroup(g, pincode, cod)));

  const stored: StoredShippingQuote = {
    shipments,
    total_cost: shipments.reduce((s, q) => s + (q.error ? 0 : q.cost), 0),
    complete: shipments.length > 0 && shipments.every(q => !q.error)
  };

  const quotedAt = new Date().toISOString();
  const quoted = shipments.filter(q => !q.error);
  // The denormalised columns describe the ORDER, so they carry the summed cost.
  // shipping_cost stays null unless every shipment quoted — a partial sum read
  // as a total would understate cost and overstate margin, which is worse than
  // showing nothing. A multi-seller order has no single courier, so it says how
  // many shipments rather than arbitrarily naming one.
  await sb
    .from("orders")
    .update({
      shipping_quote: stored,
      shipping_quoted_at: quotedAt,
      shipping_weight_kg: quoted.reduce((s, q) => s + q.weight_kg, 0) || null,
      shipping_cost: stored.complete ? Math.round(stored.total_cost) : null,
      shipping_courier:
        quoted.length === 1 ? quoted[0].courier : quoted.length > 1 ? `${quoted.length} shipments` : null
    })
    .eq("id", orderId);

  return { ok: true, view: toView(stored, { ...order, shipping_quoted_at: quotedAt }) };
}

// --- per-seller grouping ---------------------------------------------------

type SellerGroup = {
  seller_id: string;
  seller_name: string;
  pickup_pincode: string | null;
  lines: ShipmentLine[];
  /** Value of this seller's lines, rupees — Ekart's COD fee scales with it. */
  value: number;
};

/**
 * An order's items grouped by seller, each with that seller's pickup origin.
 *
 * Lines with no seller_id (pre-migration-057 Buy-now rows) fall back to the
 * product's current seller, so an old order still groups correctly instead of
 * collapsing into one anonymous shipment.
 */
async function shipmentGroupsFor(orderId: string): Promise<SellerGroup[]> {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("order_items")
    .select(
      "name, qty, line_total, seller_id, product:products(seller_id, package_length_cm, package_width_cm, package_height_cm, package_weight_kg)"
    )
    .eq("order_id", orderId);

  const rows = (data ?? []) as unknown as Array<{
    name: string;
    qty: number;
    line_total: number;
    seller_id: string | null;
    product: {
      seller_id: string | null;
      package_length_cm: number | string | null;
      package_width_cm: number | string | null;
      package_height_cm: number | string | null;
      package_weight_kg: number | string | null;
    } | null;
  }>;

  const bySeller = new Map<string, ShipmentLine[]>();
  const valueBySeller = new Map<string, number>();
  for (const r of rows) {
    const sellerId = r.seller_id ?? r.product?.seller_id ?? UNATTRIBUTED;
    valueBySeller.set(sellerId, (valueBySeller.get(sellerId) ?? 0) + (r.line_total ?? 0));
    const list = bySeller.get(sellerId) ?? [];
    list.push({
      name: r.name,
      qty: r.qty,
      package_length_cm: num(r.product?.package_length_cm),
      package_width_cm: num(r.product?.package_width_cm),
      package_height_cm: num(r.product?.package_height_cm),
      package_weight_kg: num(r.product?.package_weight_kg)
    });
    bySeller.set(sellerId, list);
  }

  const ids = [...bySeller.keys()].filter(id => id !== UNATTRIBUTED);
  const { data: sellers } = ids.length
    ? await sb.from("sellers").select("user_id, business_name, pickup_pincode").in("user_id", ids)
    : { data: [] };
  const meta = new Map(
    ((sellers ?? []) as Array<{ user_id: string; business_name: string; pickup_pincode: string | null }>).map(s => [
      s.user_id,
      s
    ])
  );

  return [...bySeller.entries()].map(([seller_id, lines]) => ({
    seller_id,
    seller_name: meta.get(seller_id)?.business_name ?? "Unknown seller",
    pickup_pincode: meta.get(seller_id)?.pickup_pincode ?? null,
    lines,
    value: valueBySeller.get(seller_id) ?? 0
  }));
}

const UNATTRIBUTED = "unattributed";

/** Quote one seller's parcel, from that seller's own pincode. */
async function quoteGroup(group: SellerGroup, deliveryPincode: string, cod: boolean): Promise<ShipmentQuote> {
  const base: ShipmentQuote = {
    seller_id: group.seller_id,
    seller_name: group.seller_name,
    pickup_pincode: group.pickup_pincode,
    cost: 0,
    courier: "--",
    etd: null,
    etd_days: null,
    weight_kg: 0,
    dimensions: null,
    exact: false
  };

  const size = deriveShipmentSize(group.lines);
  if (!size.ok) return { ...base, error: "package_not_stated", missing: size.missing };

  const parcel = {
    weight_kg: size.size.weight_kg,
    dimensions: {
      length_cm: size.size.length_cm,
      width_cm: size.size.width_cm,
      height_cm: size.size.height_cm
    },
    exact: size.size.exact
  };

  const rates = await getCourierRates({
    pickupPincode: group.pickup_pincode ?? undefined,
    deliveryPincode,
    weightKg: size.size.weight_kg,
    length_cm: size.size.length_cm,
    width_cm: size.size.width_cm,
    height_cm: size.size.height_cm,
    cod,
    codAmount: group.value,
    invoiceAmount: group.value
  });

  if (!rates.ok) return { ...base, ...parcel, error: rates.reason };

  const r: RateQuote = rates.quote;
  return {
    ...base,
    ...parcel,
    pickup_pincode: r.pickup_pincode,
    cost: Math.round(r.recommended.rate),
    courier: r.recommended.courier_name,
    etd: r.recommended.etd,
    etd_days: r.recommended.etd_days
  };
}

function toView(
  stored: StoredShippingQuote,
  order: Pick<OrderRow, "delivery_fee" | "shipping_quoted_at">
): ShippingQuoteView {
  const shipments = stored.shipments ?? [];
  const cost = shipments.reduce((s, q) => s + (q.error ? 0 : q.cost), 0);
  const charged = order.delivery_fee ?? 0;
  return {
    shipments,
    cost,
    charged,
    margin: charged - cost,
    complete: shipments.length > 0 && shipments.every(q => !q.error),
    quoted_at: order.shipping_quoted_at
  };
}

/** numeric columns arrive as strings from PostgREST; null must survive. */
function num(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
