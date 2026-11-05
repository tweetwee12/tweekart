import "server-only";

/**
 * gstinapi.in — a paid lookup of the public GST register.
 *
 *   GET https://www.gstinapi.in/v1/gstin/{gstin}?include=profile
 *   x-api-key: gak_…
 *
 * 200 costs one credit; 400 (malformed) and 404 (not registered) are free, as
 * are their 5xx failures. `include=profile` adds the constitution and costs
 * the same. Docs: https://www.gstinapi.in/docs
 *
 * This module only speaks HTTP and maps the reply. Caching, the per-account
 * cap and what a result means for an application live in
 * features/seller/gstin-register.ts.
 */

export type GstinApiData = {
  legal_name: string | null;
  trade_name: string | null;
  status: string | null;
  taxpayer_type: string | null;
  constitution: string | null;
  registration_date: string | null;
  cancellation_date: string | null;
  state_code: string | null;
  address: string | null;
  pincode: string | null;
  block_status: string | null;
  /** The provider's `data` object as received, kept for audit. */
  raw: Record<string, unknown>;
};

export type GstinApiResult =
  | { kind: "found"; data: GstinApiData }
  | { kind: "not_found" }
  /** 400: the register's own validation (usually the check digit) failed. */
  | { kind: "invalid" }
  | { kind: "error"; reason: "not_configured" | "unavailable" };

const DEFAULT_BASE = "https://www.gstinapi.in";

export function isGstinApiConfigured(): boolean {
  return !!process.env.GSTINAPI_KEY?.trim();
}

export async function fetchGstinRecord(gstin: string): Promise<GstinApiResult> {
  const key = process.env.GSTINAPI_KEY?.trim();
  if (!key) return { kind: "error", reason: "not_configured" };
  const base = (process.env.GSTINAPI_BASE_URL?.trim() || DEFAULT_BASE).replace(/\/+$/, "");
  const url = `${base}/v1/gstin/${encodeURIComponent(gstin)}?include=profile`;

  // 502 is theirs to say "the GST network hiccupped, retry"; one retry is
  // worth it because the seller is sitting on the form. Anything else is final.
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { "x-api-key": key, accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(12_000)
      });
    } catch (e) {
      console.error("[gstinapi] request failed:", e);
      return { kind: "error", reason: "unavailable" };
    }

    if (res.status === 404) return { kind: "not_found" };
    if (res.status === 400) return { kind: "invalid" };
    if (res.status === 502 && attempt === 0) {
      await new Promise(r => setTimeout(r, 800));
      continue;
    }
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      // These need a human: a bad key or an empty balance stops every check
      // until someone tops up, and the only other symptom is admins seeing
      // "Not checked" on new applications.
      if (res.status === 402) console.error("[gstinapi] OUT OF CREDITS — top up at gstinapi.in. %s", body.slice(0, 200));
      else if (res.status === 401 || res.status === 403) console.error("[gstinapi] key refused (%d): %s", res.status, body.slice(0, 200));
      else console.error("[gstinapi] HTTP %d: %s", res.status, body.slice(0, 200));
      return { kind: "error", reason: "unavailable" };
    }

    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const data = json && typeof json.data === "object" && json.data ? (json.data as Record<string, unknown>) : null;
    if (!data) {
      console.error("[gstinapi] 200 without a data object");
      return { kind: "error", reason: "unavailable" };
    }
    return { kind: "found", data: mapData(data) };
  }
  return { kind: "error", reason: "unavailable" };
}

function mapData(d: Record<string, unknown>): GstinApiData {
  const str = (k: string): string | null => {
    const v = d[k];
    if (typeof v === "number") return String(v);
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  return {
    legal_name: str("legal_name"),
    trade_name: str("trade_name"),
    status: str("status"),
    taxpayer_type: str("taxpayer_type"),
    constitution: str("business_constitution"),
    registration_date: isoDate(str("registration_date")),
    cancellation_date: isoDate(str("cancellation_date")),
    state_code: str("state_code"),
    address: str("address"),
    pincode: str("pincode"),
    block_status: str("block_status"),
    raw: d
  };
}

/**
 * The docs promise YYYY-MM-DD. The GST network itself speaks dd/mm/yyyy, so
 * that is accepted too; anything else is dropped rather than stored wrong in
 * a date column.
 */
function isoDate(v: string | null): string | null {
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}
