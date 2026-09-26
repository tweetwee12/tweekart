import "server-only";

// Pincode serviceability for the storefront's "deliver to" check
// (/api/serviceability without a product or basket).
//
// Ekart answers "do you deliver to this pincode, and with COD?" directly
// (lib/ekart.ts), with no parcel or origin needed. It deliberately exposes NO
// rate: the endpoint is unauthenticated, and what the courier charges us is
// not something to publish to anyone who can curl a pincode.

import { isEkartConfigured, pincodeServiceability } from "./ekart";
import { isValidPincode } from "./pincode";

export type ServiceabilityResult = {
  serviceable: boolean;
  pincode: string;
  eta_days: number | null;
  cod_available: boolean;
  reason?: "invalid_pincode" | "not_configured" | "lookup_failed" | "not_serviceable";
};

export async function checkServiceability(pincode: string): Promise<ServiceabilityResult> {
  const pin = pincode.trim();
  const base = { pincode: pin, eta_days: null, cod_available: false } as const;

  if (!isValidPincode(pin)) return { ...base, serviceable: false, reason: "invalid_pincode" };
  if (!isEkartConfigured()) return { ...base, serviceable: false, reason: "not_configured" };

  const res = await pincodeServiceability(pin);
  if (!res.ok) return { ...base, serviceable: false, reason: "lookup_failed" };
  if (!res.data.serviceable) return { ...base, serviceable: false, reason: "not_serviceable" };

  // The estimate depends on where the parcel leaves from, which this generic
  // check does not know; the product and basket checks give one.
  return { pincode: pin, serviceable: true, eta_days: null, cod_available: res.data.cod };
}

export type PickupServiceabilityResult = {
  pincode: string;
  /** True only when Ekart will send a rider to collect from this pincode. */
  collectible: boolean;
  city: string | null;
  state: string | null;
  reason?: "invalid_pincode" | "not_configured" | "lookup_failed" | "no_pickup";
};

/**
 * Will Ekart collect a parcel from this pincode?
 *
 * The seller-side twin of checkServiceability: that one asks whether we can
 * deliver TO a pincode, this asks whether a courier will pick up FROM one.
 * Ekart answers them separately (`forward_drop` vs `forward_pickup`) and they
 * genuinely differ — several sellers sit on pincodes Ekart happily delivers to
 * but will not collect from, which is why a seller's address cannot be cleared
 * by the storefront's check.
 *
 * A lookup that fails is NOT reported as uncollectible. We cannot tell an
 * outage from a refusal, and turning a flaky call into "your address is
 * invalid" would lock sellers out of their own listings; callers decide
 * whether to let an unknown through.
 */
export async function checkPickupServiceability(pincode: string): Promise<PickupServiceabilityResult> {
  const pin = pincode.trim();
  const base = { pincode: pin, collectible: false, city: null, state: null } as const;

  if (!isValidPincode(pin)) return { ...base, reason: "invalid_pincode" };
  if (!isEkartConfigured()) return { ...base, reason: "not_configured" };

  const res = await pincodeServiceability(pin);
  if (!res.ok) return { ...base, reason: "lookup_failed" };
  if (!res.data.pickup) {
    return { ...base, city: res.data.city, state: res.data.state, reason: "no_pickup" };
  }
  return { pincode: pin, collectible: true, city: res.data.city, state: res.data.state };
}
