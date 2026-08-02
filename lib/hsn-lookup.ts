import "server-only";

// Live HSN → description lookup via Sandbox.co.in's wrapper around the GST
// E-Way Bill "get HSN details" API. That endpoint requires an E-Way Bill
// session token (minted from a GSTIN + username + password registered on
// the government e-way bill portal), not just an API key — so this whole
// module is optional-by-design: envConfigured() gates every call, and any
// missing/invalid credential or upstream failure degrades to `ok: false`
// rather than throwing. Manual HSN entry + the 4–8 digit format check
// (validateProductDraft) never depends on this succeeding.
//
// NOTE: the exact field names in the authenticate response (`access_token`,
// `expires_in`) are best-effort from the published spec — not verified
// against a live account, since none was available while building this.
// Adjust `authenticate()` if the real response shape differs once
// SANDBOX_API_KEY / EWAYBILL_* env vars are set.

const SANDBOX_BASE_URL = "https://api.sandbox.co.in";

type Session = { token: string; expiresAt: number };
// Module-scoped — persists across warm serverless invocations of the same
// lambda so a burst of lookups doesn't re-authenticate against the e-way
// bill portal (and its login attempt limits) on every keystroke-driven call.
let cachedSession: Session | null = null;

function envConfigured(): boolean {
  return !!(
    process.env.SANDBOX_API_KEY &&
    process.env.EWAYBILL_GSTIN &&
    process.env.EWAYBILL_USERNAME &&
    process.env.EWAYBILL_PASSWORD
  );
}

async function authenticate(): Promise<string | null> {
  try {
    const res = await fetch(`${SANDBOX_BASE_URL}/gst/compliance/e-way-bill/tax-payer/authenticate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": process.env.SANDBOX_API_KEY! },
      body: JSON.stringify({
        gstin: process.env.EWAYBILL_GSTIN,
        username: process.env.EWAYBILL_USERNAME,
        password: process.env.EWAYBILL_PASSWORD
      })
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const token = json?.data?.access_token ?? null;
    const expiresIn = typeof json?.data?.expires_in === "number" ? json.data.expires_in : 3600;
    if (!token) return null;
    // Refresh a minute early so a lookup never races an about-to-expire token.
    cachedSession = { token, expiresAt: Date.now() + Math.max(expiresIn - 60, 30) * 1000 };
    return token;
  } catch {
    return null;
  }
}

async function getSessionToken(): Promise<string | null> {
  if (cachedSession && cachedSession.expiresAt > Date.now()) return cachedSession.token;
  return authenticate();
}

export type HsnLookupResult =
  | { ok: true; hsn_code: string; description: string }
  | { ok: false; reason: "not_configured" | "not_found" | "upstream_error" };

export async function lookupHsnDescription(code: string): Promise<HsnLookupResult> {
  if (!envConfigured()) return { ok: false, reason: "not_configured" };

  const token = await getSessionToken();
  if (!token) return { ok: false, reason: "upstream_error" };

  try {
    const res = await fetch(
      `${SANDBOX_BASE_URL}/gst/compliance/e-way-bill/tax-payer/hsn?hsn_code=${encodeURIComponent(code)}`,
      { headers: { authorization: token, "x-api-key": process.env.SANDBOX_API_KEY! } }
    );
    if (!res.ok) return { ok: false, reason: "upstream_error" };
    const json = await res.json().catch(() => null);
    const inner = json?.data?.data;
    if (inner?.hsnDesc) return { ok: true, hsn_code: inner.hsnCode ?? code, description: inner.hsnDesc };
    return { ok: false, reason: "not_found" };
  } catch {
    return { ok: false, reason: "upstream_error" };
  }
}
