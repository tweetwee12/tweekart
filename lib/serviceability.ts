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
