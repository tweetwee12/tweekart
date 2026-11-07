/**
 * The pure rules behind booking a seller's consignment with Ekart.
 *
 * Kept free of I/O (and of "server-only") so the arithmetic and the payload
 * shaping can be tested directly — a COD split that is off by a rupee is money
 * a courier collects from the wrong customer, and nothing downstream checks it.
 */

import { normalizeIndianPhone } from "./phone";
import { supplierStateCode } from "./gst-invoice";
import { stateCodeFromName } from "./gst-state-codes";

/**
 * Split a whole-rupee amount across parts in proportion to their weights, so
 * the parts always add back up to exactly `amount`.
 *
 * Largest-remainder rounding: every part gets its floor, then the rupees lost
 * to rounding go to the parts with the biggest fractional remainder (ties to
 * the earlier part). Rounding each part independently would drift by a rupee
 * or two on a multi-seller order, and the drift is real cash at the doorstep.
 */
export function allocateAmount(amount: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const total = weights.reduce((s, w) => s + Math.max(0, w), 0);
  // Nothing to weigh by: split evenly rather than dropping the amount.
  const effective = total > 0 ? weights.map(w => Math.max(0, w)) : weights.map(() => 1);
  const base = total > 0 ? total : weights.length;

  const exact = effective.map(w => (amount * w) / base);
  const parts = exact.map(Math.floor);
  let left = amount - parts.reduce((s, p) => s + p, 0);
  const order = exact
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) parts[order[k].i] += 1;
  return parts;
}

export type ConsignmentMoney = {
  /** Sum of this seller's line totals — what the items list adds up to. */
  items_total: number;
  /** This consignment's share of the order's delivery fee. */
  delivery_fee: number;
  /** This consignment's share of the order's discount. */
  discount: number;
  /** What the courier collects (COD) or what was paid (prepaid) for this box. */
  collectable: number;
};

/**
 * One order's money, split per parcel.
 *
 * Each parcel already carries its own delivery charge (migration 067). The
 * discount is order-level, but each box is its own COD collection, so it is
 * shared out by each seller's share of the items. The collectables then sum to
 * exactly subtotal - discount + delivery_fee, which is what the order's `total`
 * is (GST-inclusive pricing, migration 006).
 *
 * Parcels must be passed in a fixed order (by seller id) wherever the split is
 * computed — the label and the courier booking have to agree to the rupee.
 */
export function splitOrderMoney(
  discount: number,
  parcels: Array<{ items_total: number; delivery_fee: number }>
): ConsignmentMoney[] {
  const discounts = allocateAmount(
    Math.max(0, discount),
    parcels.map(p => p.items_total)
  );
  return parcels.map((p, i) => ({
    items_total: p.items_total,
    delivery_fee: Math.max(0, p.delivery_fee),
    discount: discounts[i],
    collectable: p.items_total - discounts[i] + Math.max(0, p.delivery_fee)
  }));
}

/**
 * The courier order number for one consignment. It must be unique on the
 * account, so a rebooking after a cancel gets a suffix rather than colliding
 * with the cancelled one.
 */
export function channelOrderId(orderNo: string, sellerCode: string, attempt: number): string {
  const base = `${orderNo}-${sellerCode}`;
  return attempt > 1 ? `${base}-${attempt}` : base;
}

const GST_RATE = 0.18;

export type ShipmentSource = {
  /** Unique per booking attempt (channelOrderId). */
  orderNumber: string;
  placedAt: string;
  paymentMode: "COD" | "Prepaid";
  /**
   * The seller's own invoice for this parcel (migration 106) — the number an
   * e-way bill is made out against. Without it the order number and date are
   * sent, as before.
   */
  invoice?: { number: string; date: string } | null;
  /** E-way bill number, for a parcel worth over ₹50,000 (rule 138). */
  ewbn?: string | null;
  /**
   * `goods_tax`: the GST inside the goods, each line at its own rate (migration
   * 103). Without it the platform 18% is assumed, as before.
   */
  money: ConsignmentMoney & { goods_tax?: number };
  seller: {
    name: string;
    gstin: string | null;
    address: string;
    state: string | null;
    alias: string;
  };
  buyer: {
    name: string;
    phone: string;
    /** Must differ from `phone`: Ekart refuses the two being equal. */
    alternate_phone: string;
    line1: string;
    line2: string | null;
    city: string;
    state: string;
    pincode: string;
  };
  items: Array<{ name: string; qty: number; hsn: string | null; category: string | null }>;
  size: { weight_kg: number; length_cm: number; width_cm: number; height_cm: number };
};

/** Two decimals, as Ekart's amounts are. */
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The body for Ekart's create-shipment call (schema `shipment`,
 * PUT /api/v1/package/create).
 *
 * Money: `total_amount` is what this parcel is worth to the customer —
 * goods after their share of the discount, plus this parcel's delivery charge
 * — which is also exactly what is collected on a COD parcel. Prices are
 * GST-inclusive (migration 006), so the tax is extracted from the goods, and
 * split CGST/SGST when seller and buyer are in the same state, IGST otherwise.
 */
export function buildEkartShipment(src: ShipmentSource) {
  const goods = Math.max(0, src.money.items_total - src.money.discount);
  const total = goods + src.money.delivery_fee;
  const tax = r2(src.money.goods_tax ?? (goods * GST_RATE) / (1 + GST_RATE));
  // By GST state code (the GSTIN's own state first), so "WESTBENGAL" on an old
  // address is still West Bengal. Names that match no state fall back to
  // comparing the text, as before.
  const sellerCode = supplierStateCode(src.seller.gstin, src.seller.state);
  const buyerCode = stateCodeFromName(src.buyer.state);
  const sameState =
    sellerCode && buyerCode
      ? sellerCode === buyerCode
      : !!src.seller.state && src.seller.state.trim().toLowerCase() === src.buyer.state.trim().toLowerCase();
  const taxable = r2(total - tax);
  const units = src.items.reduce((s, i) => s + i.qty, 0);
  const desc = src.items.map(i => (i.qty > 1 ? `${i.name} x${i.qty}` : i.name)).join(", ");

  return {
    seller_name: src.seller.name,
    seller_address: src.seller.address,
    // Ekart requires the field; a seller without GST registration is
    // "URP" (unregistered person) in Indian GST paperwork.
    seller_gst_tin: src.seller.gstin || "URP",
    seller_gst_amount: sameState ? r2(tax / 2) : 0,
    consignee_gst_amount: sameState ? r2(tax / 2) : 0,
    integrated_gst_amount: sameState ? 0 : tax,
    order_number: src.orderNumber,
    invoice_number: src.invoice?.number ?? src.orderNumber,
    invoice_date: src.invoice?.date ?? istDate(src.placedAt),
    ...(src.ewbn ? { ewbn: src.ewbn } : {}),
    consignee_name: src.buyer.name,
    consignee_alternate_phone: src.buyer.alternate_phone,
    products_desc: desc.slice(0, 250),
    payment_mode: src.paymentMode,
    category_of_goods: src.items.find(i => i.category)?.category ?? "General",
    ...(src.items.find(i => i.hsn)?.hsn ? { hsn_code: src.items.find(i => i.hsn)!.hsn! } : {}),
    total_amount: Math.max(1, r2(total)),
    tax_value: tax,
    taxable_amount: Math.max(1, taxable),
    commodity_value: String(Math.max(1, taxable)),
    cod_amount: src.paymentMode === "COD" ? Math.min(49999, r2(src.money.collectable)) : 0,
    quantity: Math.max(1, units),
    weight: Math.max(1, Math.ceil(src.size.weight_kg * 1000)),
    length: Math.max(1, Math.ceil(src.size.length_cm)),
    height: Math.max(1, Math.ceil(src.size.height_cm)),
    width: Math.max(1, Math.ceil(src.size.width_cm)),
    return_reason: "",
    drop_location: {
      name: src.buyer.name,
      address: [src.buyer.line1, src.buyer.line2].filter(Boolean).join(", "),
      city: src.buyer.city,
      state: src.buyer.state,
      country: "India" as const,
      phone: Number(src.buyer.phone),
      pin: Number(src.buyer.pincode)
    },
    // Registered aliases: Ekart autofills the rest (see pickup.ts).
    pickup_location: { name: src.seller.alias },
    return_location: { name: src.seller.alias }
  };
}

/** "YYYY-MM-DD" in India time. */
function istDate(iso: string): string {
  return new Date(new Date(iso).getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Upper bound for a pickup alias; kept short so every courier accepts it. */
export const PICKUP_NAME_MAX = 36;

export type PickupSource = {
  seller_code: string | null;
  seller_id: string;
  business_name: string;
  /** English name for the alias (migration 089); falls back to business_name. */
  courier_name?: string | null;
  line1: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  phone: string | null;
};

/** Ekart's address body (schema `location`, POST /api/v2/address). */
export type PickupAddress = {
  alias: string;
  phone: number;
  address_line1: string;
  address_line2: string | null;
  pincode: number;
  city: string;
  state: string;
  country: "India";
};

export type PickupAddressResult =
  | { ok: true; address: PickupAddress }
  | { ok: false; missing: Array<"address" | "city" | "state" | "pincode" | "phone"> };

/**
 * The body that registers a seller's pickup (and return) address with Ekart,
 * or which fields stop it.
 *
 * `now` makes the alias unique per registration, so a changed address is
 * registered afresh under a new alias rather than overwriting the one that
 * shipments already booked were collected from.
 */
export function buildPickupAddress(src: PickupSource, now: number): PickupAddressResult {
  const line1 = (src.line1 ?? "").trim();
  const city = (src.city ?? "").trim();
  const state = (src.state ?? "").trim();
  const pincode = (src.pincode ?? "").trim();
  const phone = normalizeIndianPhone(src.phone)?.replace(/^\+91/, "") ?? null;

  const missing: Array<"address" | "city" | "state" | "pincode" | "phone"> = [];
  if (!line1) missing.push("address");
  if (!city) missing.push("city");
  if (!state) missing.push("state");
  if (!/^[1-9][0-9]{5}$/.test(pincode)) missing.push("pincode");
  if (!phone) missing.push("phone");
  if (missing.length > 0) return { ok: false, missing };

  const prefix = (src.seller_code || src.seller_id.slice(0, 8)).replace(/[^A-Za-z0-9]/g, "");
  // Ekart's address has no name field: the alias is the only label its
  // dashboard shows for a pickup location, so it leads with the business name.
  // The seller code and registration time stay on the end — they are what
  // keep it unique — and the name is what gets shortened to fit.
  const tail = `${prefix}-${now.toString(36)}`;
  const nameRoom = PICKUP_NAME_MAX - tail.length - 1;
  const name = (src.courier_name?.trim() || src.business_name)
    .trim()
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .join("-")
    .slice(0, Math.max(nameRoom, 0))
    .replace(/-+$/, "");
  const alias = (name ? `${name}-${tail}` : tail).slice(0, PICKUP_NAME_MAX);

  return {
    ok: true,
    address: {
      alias,
      phone: Number(phone),
      // A bare "Shop 4" is not an address a courier can find; the business name
      // and city make it one without inventing anything.
      address_line1: line1.length >= 10 ? line1 : `${src.business_name.trim() || prefix}, ${line1}, ${city}`,
      address_line2: null,
      pincode: Number(pincode),
      city,
      state,
      country: "India"
    }
  };
}
