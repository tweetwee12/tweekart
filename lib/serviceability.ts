import "server-only";

// Shiprocket-backed pincode serviceability.
//
// Auth model: an "API user" (created in Shiprocket → Settings → API) gives an
// email + password; POST /auth/login exchanges those for a bearer token valid
// ~10 days. We cache it in-process and re-auth on 401.
//
// Until SHIPROCKET_EMAIL / SHIPROCKET_PASSWORD / SHIPROCKET_PICKUP_PINCODE are
// set, checkServiceability() returns { reason: "not_configured" } and the UI
// degrades gracefully.

const BASE = "https://apiv2.shiprocket.in/v1/external";

export type ServiceabilityResult = {
  serviceable: boolean;
  pincode: string;
  eta_days: number | null;
  cod_available: boolean;
  reason?: "invalid_pincode" | "not_configured" | "lookup_failed" | "not_serviceable";
};

let _token: { value: string; expiresAt: number } | null = null;

export function isServiceabilityConfigured(): boolean {
  return Boolean(
    process.env.SHIPROCKET_EMAIL &&
      process.env.SHIPROCKET_PASSWORD &&
      process.env.SHIPROCKET_PICKUP_PINCODE
  );
}

// Indian PIN codes: 6 digits, first digit 1-9.
export function isValidPincode(pincode: string): boolean {
  return /^[1-9][0-9]{5}$/.test(pincode);
}

async function getToken(): Promise<string> {
  if (_token && _token.expiresAt > Date.now()) return _token.value;
  const res = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: process.env.SHIPROCKET_EMAIL,
      password: process.env.SHIPROCKET_PASSWORD
    }),
    cache: "no-store"
  });
  if (!res.ok) throw new Error(`Shiprocket auth failed: ${res.status}`);
  const data = (await res.json()) as { token?: string };
  if (!data.token) throw new Error("Shiprocket auth returned no token");
  // Token lives ~10 days; cache for 9 to stay clear of the edge.
  _token = { value: data.token, expiresAt: Date.now() + 9 * 24 * 60 * 60 * 1000 };
  return _token.value;
}

async function serviceabilityFetch(deliveryPincode: string, retried = false): Promise<Response> {
  const token = await getToken();
  const url = new URL(`${BASE}/courier/serviceability/`);
  url.searchParams.set("pickup_postcode", process.env.SHIPROCKET_PICKUP_PINCODE!);
  url.searchParams.set("delivery_postcode", deliveryPincode);
  url.searchParams.set("weight", "0.5"); // kg — representative parcel
  url.searchParams.set("cod", "1"); // ask for COD-capable couriers too
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store"
  });
  if (res.status === 401 && !retried) {
    _token = null; // token rejected — force a fresh login and retry once
    return serviceabilityFetch(deliveryPincode, true);
  }
  return res;
}

type CourierCompany = {
  estimated_delivery_days?: string | number;
  cod?: 0 | 1 | "0" | "1";
};

export async function checkServiceability(pincode: string): Promise<ServiceabilityResult> {
  const pin = pincode.trim();
  const base = { pincode: pin, eta_days: null, cod_available: false } as const;

  if (!isValidPincode(pin)) return { ...base, serviceable: false, reason: "invalid_pincode" };
  if (!isServiceabilityConfigured()) return { ...base, serviceable: false, reason: "not_configured" };

  try {
    const res = await serviceabilityFetch(pin);
    if (!res.ok) return { ...base, serviceable: false, reason: "lookup_failed" };

    const data = (await res.json()) as {
      data?: { available_courier_companies?: CourierCompany[] };
    };
    const couriers = data?.data?.available_courier_companies ?? [];
    if (!Array.isArray(couriers) || couriers.length === 0) {
      return { ...base, serviceable: false, reason: "not_serviceable" };
    }

    const etas = couriers
      .map((c) => Number(c.estimated_delivery_days))
      .filter((n) => Number.isFinite(n) && n > 0);
    const eta_days = etas.length ? Math.min(...etas) : null;
    const cod_available = couriers.some((c) => c.cod === 1 || c.cod === "1");

    return { pincode: pin, serviceable: true, eta_days, cod_available };
  } catch {
    return { ...base, serviceable: false, reason: "lookup_failed" };
  }
}
