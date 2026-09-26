import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getCourierRates } from "@/lib/ekart";
import { isValidPincode } from "@/lib/pincode";
import { deriveShipmentSize } from "@/lib/shipment-size";
import { FLAT_DELIVERY_FEE, MAX_PARCEL_DELIVERY_FEE } from "@/lib/pricing";

/**
 * What the customer pays to have a basket delivered (migration 067).
 *
 * A basket is one parcel per seller, each leaving that seller's own pickup
 * pincode, and each is charged at the courier's rate for that route, weight
 * and box — Ekart's rate, the courier every parcel is booked with
 * (features/shipping/booking.ts). The rules:
 *
 *  - courier: the customer pays Ekart's quote (GST included), rounded up.
 *  - flat:    no rate could be had (a listing has no package size, Ekart does
 *             not serve the route, Ekart is down) — the customer pays
 *             FLAT_DELIVERY_FEE and checkout still goes through; the
 *             checkout note warns when Ekart does not serve the address.
 *  - seller:  every line in the parcel is a free-delivery listing — the
 *             customer pays nothing and the seller is charged the courier
 *             rate against their payout. Since 084 every listing is one
 *             (the seller pays delivery; Admin → Finance → Rates turns it off).
 *
 * A free-shipping coupon is applied on top, in SQL (order_delivery_parcels),
 * and by the checkout totals — not here. The result is what the server passes
 * to the order RPCs as p_delivery; the client never supplies it.
 */

export type ParcelQuote = {
  seller_id: string;
  fee: number;
  courier_quote: number | null;
  source: "courier" | "flat" | "seller";
  eta_days: number | null;
};

export type DeliveryQuote = {
  parcels: ParcelQuote[];
  /** What the customer pays, before any free-shipping coupon. */
  fee: number;
  /** When the last parcel should arrive; null when any parcel has no estimate. */
  eta_days: number | null;
};

export async function quoteDelivery(
  lines: Array<{ product_id: string; qty: number }>,
  deliveryPincode: string,
  cod: boolean
): Promise<DeliveryQuote> {
  const qtyById = new Map<string, number>();
  for (const l of lines) qtyById.set(l.product_id, (qtyById.get(l.product_id) ?? 0) + Math.max(1, l.qty));
  if (qtyById.size === 0) return { parcels: [], fee: 0, eta_days: null };

  const sb = supabaseAdmin();
  const { data } = await sb
    .from("products")
    .select("id, name, price, seller_id, free_delivery, package_length_cm, package_width_cm, package_height_cm, package_weight_kg")
    .in("id", [...qtyById.keys()]);
  const products = (data ?? []) as unknown as Array<{
    id: string;
    name: string;
    price: number;
    seller_id: string | null;
    free_delivery: boolean;
    package_length_cm: number | string | null;
    package_width_cm: number | string | null;
    package_height_cm: number | string | null;
    package_weight_kg: number | string | null;
  }>;

  // Lines without a seller are not parcels the order RPCs create either.
  const bySeller = new Map<string, typeof products>();
  for (const p of products) {
    if (!p.seller_id) continue;
    bySeller.set(p.seller_id, [...(bySeller.get(p.seller_id) ?? []), p]);
  }
  if (bySeller.size === 0) return { parcels: [], fee: 0, eta_days: null };

  const { data: sellers } = await sb
    .from("sellers")
    .select("user_id, pickup_pincode")
    .in("user_id", [...bySeller.keys()]);
  const pickupBySeller = new Map(
    ((sellers ?? []) as Array<{ user_id: string; pickup_pincode: string | null }>).map(s => [s.user_id, s.pickup_pincode])
  );

  const pin = deliveryPincode.trim();
  const parcels = await Promise.all(
    [...bySeller.entries()].map(async ([sellerId, items]): Promise<ParcelQuote> => {
      const sellerPays = items.every(p => p.free_delivery);
      const quote = isValidPincode(pin) ? await rateParcel(items, qtyById, pickupBySeller.get(sellerId) ?? undefined, pin, cod) : null;

      if (sellerPays) {
        // With no rate the seller is charged the flat fee (the customer's old
        // fallback) rather than nothing; booking replaces it with the real
        // rate (seller_shipping_charge, 067).
        return { seller_id: sellerId, fee: 0, courier_quote: quote?.rate ?? FLAT_DELIVERY_FEE, source: "seller", eta_days: quote?.eta ?? null };
      }
      if (!quote) {
        return { seller_id: sellerId, fee: FLAT_DELIVERY_FEE, courier_quote: null, source: "flat", eta_days: null };
      }
      return { seller_id: sellerId, fee: quote.rate, courier_quote: quote.rate, source: "courier", eta_days: quote.eta };
    })
  );
  // Stable order, so the same basket always prices identically.
  parcels.sort((a, b) => a.seller_id.localeCompare(b.seller_id));

  const etas = parcels.map(p => p.eta_days);
  return {
    parcels,
    fee: parcels.reduce((s, p) => s + p.fee, 0),
    eta_days: etas.length > 0 && etas.every((e): e is number => e != null) ? Math.max(...etas) : null
  };
}

async function rateParcel(
  items: Array<{
    id: string;
    name: string;
    price: number;
    package_length_cm: number | string | null;
    package_width_cm: number | string | null;
    package_height_cm: number | string | null;
    package_weight_kg: number | string | null;
  }>,
  qtyById: Map<string, number>,
  pickupPincode: string | undefined,
  deliveryPincode: string,
  cod: boolean
): Promise<{ rate: number; eta: number | null } | null> {
  const size = deriveShipmentSize(
    items.map(p => ({
      name: p.name,
      qty: qtyById.get(p.id) ?? 1,
      package_length_cm: num(p.package_length_cm),
      package_width_cm: num(p.package_width_cm),
      package_height_cm: num(p.package_height_cm),
      package_weight_kg: num(p.package_weight_kg)
    }))
  );
  if (!size.ok) return null;

  // Ekart's COD fee is a share of what it collects (2%, ₹30 minimum), so the
  // parcel's value goes into the quote. List prices: close enough for a fee.
  const value = items.reduce((s, p) => s + (p.price ?? 0) * (qtyById.get(p.id) ?? 1), 0);
  const rates = await getCourierRates({
    pickupPincode,
    deliveryPincode,
    weightKg: size.size.weight_kg,
    length_cm: size.size.length_cm,
    width_cm: size.size.width_cm,
    height_cm: size.size.height_cm,
    cod,
    codAmount: value,
    invoiceAmount: value
  });
  if (!rates.ok) return null;

  const rate = Math.ceil(rates.quote.recommended.rate);
  // A zero or absurd rate is a bad quote, not a free or ruinous delivery.
  if (!(rate > 0) || rate > MAX_PARCEL_DELIVERY_FEE) return null;
  return { rate, eta: rates.quote.recommended.etd_days };
}

/** The delivery pincode for a checkout: the chosen address, else the default one. */
export async function checkoutPincode(userId: string, addressId?: string | null): Promise<string | null> {
  const sb = supabaseAdmin();
  let q = sb.from("addresses").select("pincode").eq("user_id", userId);
  q = addressId ? q.eq("id", addressId) : q.order("is_default", { ascending: false }).order("created_at", { ascending: false });
  const { data } = await q.limit(1).maybeSingle();
  const pin = (data as { pincode: string | null } | null)?.pincode?.trim() ?? "";
  return isValidPincode(pin) ? pin : null;
}

function num(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}
