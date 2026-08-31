import "server-only";

// India Post pincode lookup — public, no API key. Covers all India pincodes.
const BASE = "https://api.postalpincode.in/pincode";

export type PincodeLookupResult =
  | { ok: true; city: string; district: string; state: string }
  | { ok: false; reason: "invalid_pincode" | "not_found" | "lookup_failed" };

type PostOffice = { District?: string; State?: string; Name?: string };
type ApiResponse = { Status?: string; PostOffice?: PostOffice[] | null };

export function isValidPincode(pincode: string): boolean {
  return /^[1-9][0-9]{5}$/.test(pincode);
}

export async function lookupPincode(pincode: string): Promise<PincodeLookupResult> {
  const pin = pincode.trim();
  if (!isValidPincode(pin)) return { ok: false, reason: "invalid_pincode" };

  try {
    const res = await fetch(`${BASE}/${pin}`, { cache: "no-store" });
    if (!res.ok) return { ok: false, reason: "lookup_failed" };

    const data = (await res.json()) as ApiResponse[] | ApiResponse;
    const entry = Array.isArray(data) ? data[0] : data;
    const office = entry?.PostOffice?.[0];
    if (entry?.Status !== "Success" || !office?.State || !office?.District) {
      return { ok: false, reason: "not_found" };
    }

    return { ok: true, city: office.District, district: office.District, state: office.State };
  } catch {
    return { ok: false, reason: "lookup_failed" };
  }
}
