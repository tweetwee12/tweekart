import "server-only";
import { isValidPincode } from "./pincode";
import { toTrackEvent, type TrackEvent } from "./shipment-tracking";

/**
 * Ekart Elite API client — the courier for every parcel (decided 2026-09-18,
 * replacing Shiprocket).
 *
 * Spec: docs/ekart/openapi.yaml (Ekart API Docs v3.8.9). Base URL
 * https://app.elite.ekartlogistics.in; weights in GRAMS, dimensions in CM.
 *
 * Auth: POST /integrations/v2/auth/token/{client_id} with {username, password}
 * returns a bearer token valid ~24h. It is cached in-process and re-fetched on
 * a 401. The token never leaves the server.
 *
 * There is no staging environment: every create/cancel call acts on real
 * parcels and real money. Read calls (rates, serviceability, track) are free.
 *
 * Until EKART_CLIENT_ID / EKART_USERNAME / EKART_PASSWORD are set every call
 * returns { ok: false, reason: "not_configured" } and callers degrade.
 */

const BASE = (process.env.EKART_BASE_URL || "https://app.elite.ekartlogistics.in").replace(/\/+$/, "");

export function isEkartConfigured(): boolean {
  return Boolean(process.env.EKART_CLIENT_ID && process.env.EKART_USERNAME && process.env.EKART_PASSWORD);
}

/** Origin for a parcel whose seller has no pickup pincode (platform default). */
export function fallbackPickupPincode(): string {
  return process.env.EKART_PICKUP_PINCODE ?? process.env.SHIPROCKET_PICKUP_PINCODE ?? "";
}

// --- auth -------------------------------------------------------------------

let _token: { value: string; expiresAt: number } | null = null;

export function invalidateToken(): void {
  _token = null;
}

async function getToken(): Promise<string> {
  if (_token && _token.expiresAt > Date.now()) return _token.value;
  const res = await fetch(`${BASE}/integrations/v2/auth/token/${encodeURIComponent(process.env.EKART_CLIENT_ID ?? "")}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: process.env.EKART_USERNAME, password: process.env.EKART_PASSWORD }),
    cache: "no-store"
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; token_type?: string; expires_in?: number };
  if (!res.ok || !data.access_token) throw new Error(`ekart_auth_failed_${res.status}`);
  // Refresh ten minutes before Ekart says it expires.
  const ttl = Math.max(60, (data.expires_in ?? 86400) - 600) * 1000;
  _token = { value: `${data.token_type || "Bearer"} ${data.access_token}`, expiresAt: Date.now() + ttl };
  return _token.value;
}

/** Authenticated call with one automatic retry after a 401. */
async function ekartFetch(path: string, init: { method: string; body?: unknown; accept?: string }): Promise<Response> {
  const call = async () =>
    fetch(`${BASE}${path}`, {
      method: init.method,
      headers: {
        Authorization: await getToken(),
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(init.accept ? { Accept: init.accept } : {})
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store"
    });
  const res = await call();
  if (res.status !== 401) return res;
  invalidateToken();
  return call();
}

export type CallResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: "not_configured" | "rejected" | "unreachable"; message: string };

/** Ekart's own words from an error body ({statusCode, code, message, description}). */
export function ekartMessage(json: unknown, status?: number): string {
  const j = (json ?? {}) as Record<string, unknown>;
  for (const k of ["description", "remark", "message", "error"]) {
    if (typeof j[k] === "string" && j[k]) return j[k] as string;
  }
  return status ? `Ekart refused the request (${status}).` : "Ekart refused the request.";
}

async function callJson<T>(
  path: string,
  init: { method: string; body?: unknown },
  pick: (json: unknown) => T | string
): Promise<CallResult<T>> {
  if (!isEkartConfigured()) return { ok: false, reason: "not_configured", message: "Ekart is not connected." };
  let res: Response;
  try {
    res = await ekartFetch(path, init);
  } catch (e) {
    return { ok: false, reason: "unreachable", message: e instanceof Error ? e.message : "Ekart did not answer." };
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) return { ok: false, reason: "rejected", message: ekartMessage(json, res.status) };
  // `pick` returns a string for a refusal inside a 200 (e.g. {status:false}).
  const picked = pick(json);
  if (typeof picked === "string") return { ok: false, reason: "rejected", message: picked };
  return { ok: true, data: picked };
}

// --- rates ------------------------------------------------------------------

export type CourierQuote = {
  courier_name: string;
  /** Total charge in rupees: freight + fuel + COD fee + GST. */
  rate: number;
  freight_charge: number | null;
  cod_charge: number | null;
  tax: number | null;
  /** Delivery estimate in days (Ekart's upper bound). */
  etd_days: number | null;
  etd: string | null;
  cod_available: boolean;
};

export type RateQuote = {
  recommended: CourierQuote;
  options: CourierQuote[];
  pickup_pincode: string;
  delivery_pincode: string;
  weight_kg: number;
};

export type RateResult =
  | { ok: true; quote: RateQuote }
  | { ok: false; reason: "not_configured" | "invalid_pincode" | "no_pickup_location" | "not_serviceable" | "lookup_failed" };

/**
 * What Ekart charges to move one parcel, from the seller's pickup pincode to
 * the delivery pincode (POST /data/v3/serviceability).
 *
 * COD changes the price (Ekart's COD fee scales with the amount collected), so
 * a COD quote needs the amount; without one the parcel value is used.
 */
export async function getCourierRates(input: {
  pickupPincode?: string;
  deliveryPincode: string;
  weightKg: number;
  length_cm: number;
  width_cm: number;
  height_cm: number;
  cod?: boolean;
  /** What the courier collects on a COD parcel, in rupees. */
  codAmount?: number;
  /** Value of the goods, in rupees. */
  invoiceAmount?: number;
}): Promise<RateResult> {
  const delivery = input.deliveryPincode.trim();
  if (!isValidPincode(delivery)) return { ok: false, reason: "invalid_pincode" };
  if (!isEkartConfigured()) return { ok: false, reason: "not_configured" };
  const pickup = (input.pickupPincode ?? "").trim() || fallbackPickupPincode();
  if (!isValidPincode(pickup)) return { ok: false, reason: "no_pickup_location" };

  const grams = Math.max(1, Math.ceil(input.weightKg * 1000));
  const dims = [input.length_cm, input.width_cm, input.height_cm].map(d => Math.max(1, Math.ceil(d)));
  const invoice = Math.max(1, Math.round(input.invoiceAmount ?? input.codAmount ?? 1));
  const codAmount = input.cod ? Math.min(49999, Math.max(1, Math.round(input.codAmount ?? invoice))) : 0;

  // Rates move daily at most; checkout asks for the same parcel several times.
  const key = [pickup, delivery, grams, ...dims, input.cod ? codAmount : 0, invoice].join("|");
  const hit = _rateCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.result;

  const result = await fetchRates(pickup, delivery, grams, dims, !!input.cod, codAmount, invoice, input.weightKg);
  if (result.ok || result.reason === "not_serviceable") {
    if (_rateCache.size > 2000) _rateCache.clear();
    _rateCache.set(key, { result, expiresAt: Date.now() + 10 * 60 * 1000 });
  }
  return result;
}

const _rateCache = new Map<string, { result: RateResult; expiresAt: number }>();

type RawV3Option = {
  tat?: { min?: number | string; max?: number | string };
  forwardDeliveredCharges?: {
    forwardFreight?: string | number;
    forwardFuelSurcharge?: string | number;
    codCharges?: string | number;
    deliveredTotalTax?: string | number;
    totalForwardDeliveredEstimate?: string | number;
  };
  vendor?: string;
  courierName?: string;
};

async function fetchRates(
  pickup: string,
  delivery: string,
  grams: number,
  dims: number[],
  cod: boolean,
  codAmount: number,
  invoice: number,
  weightKg: number
): Promise<RateResult> {
  let res: Response;
  try {
    res = await ekartFetch("/data/v3/serviceability", {
      method: "POST",
      body: {
        pickupPincode: pickup,
        dropPincode: delivery,
        length: String(dims[0]),
        width: String(dims[1]),
        height: String(dims[2]),
        weight: String(grams),
        paymentType: cod ? "COD" : "Prepaid",
        serviceType: "SURFACE",
        invoiceAmount: String(invoice),
        ...(cod ? { codAmount: String(codAmount) } : {})
      }
    });
  } catch {
    return { ok: false, reason: "lookup_failed" };
  }
  const json = await res.json().catch(() => null);
  // An unserved route is a 200 with an empty list. A 400 is a validation error
  // (SWIFT_VALIDATION_EXCEPTION) — only an unserviceable pincode among those
  // means "no courier"; anything else is our request being wrong.
  if (!res.ok) {
    const says = ekartMessage(json, res.status);
    return { ok: false, reason: res.status === 400 && /unserviceable/i.test(says) ? "not_serviceable" : "lookup_failed" };
  }
  const raw = (Array.isArray(json) ? json : []) as RawV3Option[];
  const options = raw
    .map((o): CourierQuote | null => {
      const c = o.forwardDeliveredCharges ?? {};
      const rate = num(c.totalForwardDeliveredEstimate);
      if (rate == null || rate <= 0) return null;
      const etd = num(o.tat?.max) ?? num(o.tat?.min);
      return {
        courier_name: o.vendor || o.courierName || "Ekart",
        rate,
        freight_charge: num(c.forwardFreight),
        cod_charge: num(c.codCharges),
        tax: num(c.deliveredTotalTax),
        etd_days: etd,
        etd: etd != null ? `${etd} day${etd === 1 ? "" : "s"}` : null,
        // Known only when a COD price came back; a prepaid quote says nothing
        // about COD — ask pincodeServiceability() for that.
        cod_available: cod
      };
    })
    .filter((o): o is CourierQuote => o !== null)
    .sort((a, b) => a.rate - b.rate);
  if (options.length === 0) return { ok: false, reason: "not_serviceable" };
  return {
    ok: true,
    quote: { recommended: options[0], options, pickup_pincode: pickup, delivery_pincode: delivery, weight_kg: weightKg }
  };
}

/**
 * Is a single pincode served at all, and with COD? (GET /api/v2/serviceability/{pincode})
 *
 * Ekart answers the two directions separately, and they are not the same
 * question: `forward_drop` is "can we deliver to a customer here", `pickup`
 * (its `forward_pickup`) is "can we collect from a seller here". A pincode can
 * be one and not the other, which is why a seller's address needs its own
 * check rather than reusing the storefront's delivery one.
 */
export async function pincodeServiceability(
  pincode: string
): Promise<
  CallResult<{
    serviceable: boolean;
    pickup: boolean;
    cod: boolean;
    maxCod: number | null;
    city: string | null;
    state: string | null;
  }>
> {
  return callJson(`/api/v2/serviceability/${encodeURIComponent(pincode)}`, { method: "GET" }, json => {
    const j = (json ?? {}) as { status?: boolean; details?: Record<string, unknown> };
    const d = j.details ?? {};
    return {
      serviceable: j.status === true && d.forward_drop !== false,
      pickup: j.status === true && d.forward_pickup === true,
      cod: d.cod === true,
      maxCod: num(d.max_cod_amount as string | number | undefined),
      city: typeof d.city === "string" ? d.city : null,
      state: typeof d.state === "string" ? d.state : null
    };
  });
}

// --- pickup addresses ------------------------------------------------------

export type EkartAddress = {
  alias: string;
  phone: number;
  address_line1: string;
  address_line2?: string | null;
  pincode: number;
  city: string;
  state: string;
  country: "India";
};

/** Register a seller's pickup (and return) address under an alias. */
export function addAddress(address: EkartAddress): Promise<CallResult<{ alias: string }>> {
  return callJson("/api/v2/address", { method: "POST", body: address }, json => {
    const j = (json ?? {}) as { status?: boolean; alias?: string; remark?: string };
    return j.status === false ? j.remark || "Ekart did not save the address." : { alias: j.alias || address.alias };
  });
}

export function listAddresses(): Promise<CallResult<Array<{ alias: string; pincode: string | null }>>> {
  return callJson("/api/v2/addresses", { method: "GET" }, json => {
    const list = (Array.isArray(json) ? json : ((json as { data?: unknown })?.data ?? [])) as Array<Record<string, unknown>>;
    return list.map(a => ({ alias: String(a.alias ?? a.name ?? ""), pincode: a.pincode != null ? String(a.pincode) : null }));
  });
}

// --- shipments ---------------------------------------------------------------

export type EkartLocation = {
  name: string;
  address: string;
  city: string;
  state: string;
  country: "India";
  phone: number;
  pin: number;
};

/** The create payload (schema `shipment`). Amounts are rupees, weight grams, sizes cm. */
export type EkartShipmentInput = {
  seller_name: string;
  seller_address: string;
  seller_gst_tin: string;
  seller_gst_amount: number;
  consignee_gst_amount: number;
  integrated_gst_amount: number;
  order_number: string;
  invoice_number: string;
  invoice_date: string;
  consignee_name: string;
  consignee_alternate_phone: string;
  products_desc: string;
  payment_mode: "COD" | "Prepaid";
  category_of_goods: string;
  hsn_code?: string;
  total_amount: number;
  tax_value: number;
  taxable_amount: number;
  commodity_value: string;
  cod_amount: number;
  quantity: number;
  weight: number;
  length: number;
  height: number;
  width: number;
  return_reason: string;
  drop_location: EkartLocation;
  /** A registered alias: {name: alias} autofills the rest. */
  pickup_location: { name: string };
  return_location: { name: string };
};

export function createShipment(
  input: EkartShipmentInput
): Promise<CallResult<{ tracking_id: string; vendor: string | null; wbn: string | null }>> {
  return callJson("/api/v1/package/create", { method: "PUT", body: input }, json => {
    const j = (json ?? {}) as { status?: boolean; remark?: string; tracking_id?: string; vendor?: string; barcodes?: { wbn?: string } };
    if (j.status === false || !j.tracking_id) return j.remark || ekartMessage(json);
    return { tracking_id: j.tracking_id, vendor: j.vendor ?? null, wbn: j.barcodes?.wbn ?? null };
  });
}

/** Ekart prints at most this many labels in one PDF. */
export const EKART_LABELS_MAX = 100;

/** The courier label PDF for one shipment, or one PDF of several (≤ EKART_LABELS_MAX). */
export async function labelPdf(trackingIds: string | string[]): Promise<CallResult<ArrayBuffer>> {
  if (!isEkartConfigured()) return { ok: false, reason: "not_configured", message: "Ekart is not connected." };
  const ids = (Array.isArray(trackingIds) ? trackingIds : [trackingIds]).slice(0, EKART_LABELS_MAX);
  try {
    const res = await ekartFetch("/api/v1/package/label?json_only=false", {
      method: "POST",
      body: { ids },
      accept: "application/pdf, application/octet-stream"
    });
    if (!res.ok) return { ok: false, reason: "rejected", message: ekartMessage(await res.json().catch(() => null), res.status) };
    return { ok: true, data: await res.arrayBuffer() };
  } catch (e) {
    return { ok: false, reason: "unreachable", message: e instanceof Error ? e.message : "Ekart did not answer." };
  }
}

/** Cancel before pickup. */
export function cancelShipment(trackingId: string): Promise<CallResult<true>> {
  return callJson(
    `/api/v1/package/cancel?tracking_id=${encodeURIComponent(trackingId)}`,
    { method: "DELETE" },
    json => {
      const acks = ((json as { data?: Array<{ status?: boolean; remark?: string }> })?.data ?? []) as Array<{
        status?: boolean;
        remark?: string;
      }>;
      const refused = acks.find(a => a.status === false);
      return refused ? refused.remark || "Ekart did not cancel the shipment." : (true as const);
    }
  );
}

/** Current tracking (GET /api/v1/track/{id} — an open API, but called authenticated). */
export function trackShipment(
  trackingId: string
): Promise<CallResult<{ status: string | null; edd: number | null; pickupTime: number | null; events: TrackEvent[] }>> {
  return callJson(`/api/v1/track/${encodeURIComponent(trackingId)}`, { method: "GET" }, json => {
    const j = (json ?? {}) as Record<string, unknown>;
    const track = ((j.track as Record<string, unknown> | undefined) ?? j) as Record<string, unknown>;
    const details = Array.isArray(track.details) ? (track.details as unknown[]) : [];
    const events = [...details, track].map(toTrackEvent).filter((e): e is TrackEvent => e !== null);
    return {
      status: typeof track.status === "string" ? track.status : null,
      edd: num((j.edd ?? track.edd) as number | string | undefined),
      pickupTime: num(track.pickupTime as number | string | undefined),
      events
    };
  });
}

/** Public tracking page for a shipment. */
export function trackingUrl(trackingId: string): string {
  return `https://app.elite.ekartlogistics.in/track/${encodeURIComponent(trackingId)}`;
}

// --- webhooks ------------------------------------------------------------------

export function listWebhooks(): Promise<CallResult<Array<{ id: string; url: string; topics: string[]; active: boolean }>>> {
  return callJson("/api/v2/webhook", { method: "GET" }, json =>
    ((Array.isArray(json) ? json : []) as Array<Record<string, unknown>>).map(w => ({
      id: String(w.id ?? ""),
      url: String(w.url ?? ""),
      topics: (w.topics as string[]) ?? [],
      active: w.active !== false
    }))
  );
}

export function addWebhook(input: { url: string; secret: string; topics: Array<"track_updated" | "shipment_created" | "shipment_recreated"> }) {
  return callJson("/api/v2/webhook", { method: "POST", body: { ...input, active: true } }, json => {
    const j = (json ?? {}) as { id?: string };
    return j.id ? { id: j.id } : ekartMessage(json);
  });
}

function num(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
