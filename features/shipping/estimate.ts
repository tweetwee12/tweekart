import "server-only";
import { getCourierRates, isEkartConfigured } from "@/lib/ekart";
import { isValidPincode } from "@/lib/pincode";
import { COD_MAX, FLAT_DELIVERY_FEE, MAX_PARCEL_DELIVERY_FEE } from "@/lib/pricing";

/**
 * "What will delivery cost my buyers?" — asked while a seller is still filling
 * in the product form, so the box size and weight are still a decision.
 *
 * A marketplace parcel is priced from the seller's own pickup pincode to the
 * buyer's, so there is no one answer; three sample destinations bracket it:
 * the seller's own area, Kolkata, and Delhi (as far as most of India gets from
 * Bengal — Mumbai and Bengaluru quote the same). Each is priced the way
 * checkout will price it (features/shipping/pricing.ts): Ekart's rate rounded
 * up, pay-online and cash-on-delivery, for one unit at the listing's price.
 */

export type EstimateRow = {
  label: string;
  pincode: string;
  eta_days: number | null;
  /** Delivery the buyer pays when paying online; null = no rate (checkout charges the flat fee). */
  online: number | null;
  /** The same with cash on delivery; null when COD cannot apply (price over the COD limit) or no rate. */
  cod: number | null;
};

export type DeliveryEstimate =
  | { ok: true; pickup_pincode: string; price: number; flat_fee: number; cod_allowed: boolean; rows: EstimateRow[] }
  | { ok: false; reason: "invalid" | "no_pickup_pincode" | "not_configured" };

const SAMPLES = [
  { label: "Kolkata", pincode: "700001" },
  { label: "Delhi, Mumbai & other far cities", pincode: "110001" }
];

export async function estimatePackageDelivery(input: {
  pickupPincode: string | null;
  weightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  price: number;
}): Promise<DeliveryEstimate> {
  const { weightKg, lengthCm, widthCm, heightCm } = input;
  if (![weightKg, lengthCm, widthCm, heightCm].every(v => Number.isFinite(v) && v > 0)) return { ok: false, reason: "invalid" };
  if (!isEkartConfigured()) return { ok: false, reason: "not_configured" };
  const pickup = (input.pickupPincode ?? "").trim();
  if (!isValidPincode(pickup)) return { ok: false, reason: "no_pickup_pincode" };

  const price = Math.max(1, Math.round(Number.isFinite(input.price) && input.price > 0 ? input.price : 1));
  const codAllowed = price <= COD_MAX;
  const destinations = [{ label: "Near you", pincode: pickup }, ...SAMPLES.filter(s => s.pincode !== pickup)];

  const quote = async (deliveryPincode: string, cod: boolean) => {
    const r = await getCourierRates({
      pickupPincode: pickup,
      deliveryPincode,
      weightKg,
      length_cm: lengthCm,
      width_cm: widthCm,
      height_cm: heightCm,
      cod,
      codAmount: price,
      invoiceAmount: price
    });
    if (!r.ok) return { fee: null, eta: null };
    const fee = Math.ceil(r.quote.recommended.rate);
    return {
      fee: fee > 0 && fee <= MAX_PARCEL_DELIVERY_FEE ? fee : null,
      eta: r.quote.recommended.etd_days && r.quote.recommended.etd_days > 0 ? r.quote.recommended.etd_days : null
    };
  };

  const rows = await Promise.all(
    destinations.map(async d => {
      const [online, cod] = await Promise.all([quote(d.pincode, false), codAllowed ? quote(d.pincode, true) : null]);
      return { label: d.label, pincode: d.pincode, eta_days: online.eta, online: online.fee, cod: cod?.fee ?? null };
    })
  );
  return { ok: true, pickup_pincode: pickup, price, flat_fee: FLAT_DELIVERY_FEE, cod_allowed: codAllowed, rows };
}

/** The request body both estimate routes take. */
export function readEstimateBody(body: unknown) {
  const b = (body ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => Number(v);
  return {
    weightKg: n(b.weight_kg),
    lengthCm: n(b.length_cm),
    widthCm: n(b.width_cm),
    heightCm: n(b.height_cm),
    price: n(b.price)
  };
}
