import "server-only";
import type { GstProvider } from "../provider";
import type {
  GstFailureReason,
  GstIdentity,
  GstOtpConfirmResult,
  GstOtpRequest,
  GstOtpSession,
  GstOtpStartResult
} from "../types";
import { decryptSek, encryptAppKey, encryptOtp, generateAppKey, newTxnId, normalizePublicKey } from "../crypto";

/**
 * GSTN taxpayer authentication, as reached through a GSP.
 *
 * The flow, straight from the GST developer portal's "Taxpayer API
 * Authentication" spec:
 *
 *   POST {base}/taxpayerapi/v1.0/authenticate
 *     { action: "OTPREQUEST", username, app_key }
 *        -> status_cd "1", and GSTN sends an OTP to the mobile AND email
 *           registered against that GSTIN.
 *
 *   POST {base}/taxpayerapi/v1.0/authenticate
 *     { action: "AUTHTOKEN", username, app_key, otp }
 *        -> status_cd "1", auth_token, sek, expiry (~6 hours).
 *
 * Holding that auth token is the proof. We do not keep it: Tweekart has no
 * business filing anyone's returns, and an unused token sitting in our
 * database is a liability, not an asset. It is verified, the GSTIN is stamped,
 * and the session row is dropped.
 *
 * WHAT BINDS THE PROOF TO THE GSTIN
 * The `gstin` and `state-cd` headers travel with both calls. GSTN authenticates
 * the username *in the context of that GSTIN* and rejects the pair when the
 * username does not hold it, so a successful AUTHTOKEN means this person
 * controls this registration — not merely that they hold some GST account.
 *
 * WHAT THE SELLER MUST DO FIRST
 * Switch on My Profile -> Manage API Access on gst.gov.in. Without it GSTN
 * refuses the OTP request outright, which is why the modal walks them through
 * it as step one instead of letting them hit a bare error.
 */
export class GstnProvider implements GstProvider {
  readonly name = "gstn";

  /**
   * Config is read per call, not in the constructor: the factory builds this
   * adapter at module load, and throwing there would take out every route that
   * transitively imports it, including ones with nothing to do with GST.
   */
  private config() {
    const base = process.env.GSTN_BASE_URL?.replace(/\/+$/, "");
    const clientId = process.env.GSTN_CLIENT_ID;
    const clientSecret = process.env.GSTN_CLIENT_SECRET;
    const publicKey = process.env.GSTN_PUBLIC_KEY;
    if (!base || !clientId || !clientSecret || !publicKey) return null;
    return { base, clientId, clientSecret, publicKey: normalizePublicKey(publicKey) };
  }

  private headers(
    cfg: NonNullable<ReturnType<GstnProvider["config"]>>,
    gstin: string,
    username: string,
    txn: string,
    ip: string
  ): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      clientid: cfg.clientId,
      "client-secret": cfg.clientSecret,
      // The GSTIN's own state code. GSTN routes on this, and it is the first
      // two characters of the GSTIN by construction.
      "state-cd": gstin.slice(0, 2),
      // GSTN wants the END USER's IP, not ours — it is part of their audit
      // trail for who authenticated. Passed through from the request.
      "ip-usr": ip,
      txn,
      username,
      gstin
    };
    // Resellers sit in front of GSTN and add their own auth on top (Vayana's
    // X-Asp-Auth-Token / -Signature, ClearTax's X-Cleartax-Auth-Token, and so
    // on). Rather than a class per GSP, extra headers are configured as JSON —
    // the GSTN handshake underneath is identical for all of them.
    const extra = process.env.GSTN_EXTRA_HEADERS;
    if (extra) {
      try {
        for (const [k, v] of Object.entries(JSON.parse(extra) as Record<string, string>)) headers[k] = String(v);
      } catch {
        console.error("[gst] GSTN_EXTRA_HEADERS is not valid JSON — ignoring it");
      }
    }
    return headers;
  }

  async requestOtp({ gstin, username, ip }: GstOtpRequest): Promise<GstOtpStartResult> {
    const cfg = this.config();
    if (!cfg) return { ok: false, reason: "not_configured" };

    const appKey = generateAppKey();
    const txn = newTxnId();

    let body: unknown;
    try {
      const res = await fetch(`${cfg.base}/taxpayerapi/v1.0/authenticate`, {
        method: "POST",
        headers: this.headers(cfg, gstin, username, txn, ip),
        body: JSON.stringify({
          action: "OTPREQUEST",
          username,
          app_key: encryptAppKey(appKey, cfg.publicKey)
        }),
        // GSTN is slow under load and a hung request strands the seller on a
        // spinner; fail fast enough that they can retry.
        signal: AbortSignal.timeout(20_000)
      });
      body = await res.json().catch(() => null);
      if (!res.ok && !body) return { ok: false, reason: "upstream_error" };
    } catch (e) {
      console.error("[gst] OTPREQUEST failed:", e);
      return { ok: false, reason: "upstream_error" };
    }

    if (statusOf(body) !== "1") return { ok: false, reason: mapError(body) };
    // The app key goes back to the caller to persist: AUTHTOKEN must present
    // the very same one, and this process will not be alive to remember it.
    return { ok: true, session: { app_key: appKey, txn } };
  }

  async confirmOtp({
    gstin,
    username,
    ip,
    otp,
    session
  }: GstOtpRequest & { otp: string; session: GstOtpSession }): Promise<GstOtpConfirmResult> {
    const cfg = this.config();
    if (!cfg) return { ok: false, reason: "not_configured" };

    let body: unknown;
    try {
      const res = await fetch(`${cfg.base}/taxpayerapi/v1.0/authenticate`, {
        method: "POST",
        headers: this.headers(cfg, gstin, username, session.txn, ip),
        body: JSON.stringify({
          action: "AUTHTOKEN",
          username,
          app_key: encryptAppKey(session.app_key, cfg.publicKey),
          otp: encryptOtp(otp, session.app_key)
        }),
        signal: AbortSignal.timeout(20_000)
      });
      body = await res.json().catch(() => null);
      if (!res.ok && !body) return { ok: false, reason: "upstream_error" };
    } catch (e) {
      console.error("[gst] AUTHTOKEN failed:", e);
      return { ok: false, reason: "upstream_error" };
    }

    if (statusOf(body) !== "1") return { ok: false, reason: mapError(body) };

    const record = body as Record<string, unknown>;
    const authToken = typeof record.auth_token === "string" ? record.auth_token : null;
    const sek = typeof record.sek === "string" ? record.sek : null;
    if (!authToken || !sek) {
      console.error("[gst] AUTHTOKEN returned status 1 without auth_token/sek");
      return { ok: false, reason: "upstream_error" };
    }

    // Decrypting the SEK under our app key is the last check that this reply
    // belongs to our handshake: only the holder of the app key we RSA-sealed
    // to GSTN could have produced it. A failure here is a broken or spoofed
    // response, not a wrong OTP — GSTN would have said so in status_cd.
    try {
      decryptSek(sek, session.app_key);
    } catch (e) {
      console.error("[gst] SEK did not decrypt under our app key:", e);
      return { ok: false, reason: "upstream_error" };
    }

    // Proven. The token is deliberately not persisted — see the class note.
    // Business details come from the public lookup, which needs no token; a
    // lookup outage must not sink a verification that already succeeded.
    const identity = (await this.lookup(gstin)) ?? blankIdentity(gstin);
    return { ok: true, identity };
  }

  async lookup(gstin: string): Promise<GstIdentity | null> {
    const cfg = this.config();
    if (!cfg) return null;
    try {
      const res = await fetch(`${cfg.base}/commonapi/v1.1/search?action=TP&gstin=${encodeURIComponent(gstin)}`, {
        headers: this.headers(cfg, gstin, "", newTxnId(), "0.0.0.0"),
        signal: AbortSignal.timeout(15_000)
      });
      if (!res.ok) return null;
      const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!json) return null;
      // GSPs disagree about the envelope: some return GSTN's payload as-is,
      // some wrap it in `data`, some hand back `data` as a JSON *string*.
      const raw = json.data ?? json;
      const payload = (typeof raw === "string" ? safeParse(raw) : raw) as Record<string, unknown> | null;
      if (!payload || typeof payload !== "object") return null;
      return parseIdentity(gstin, payload);
    } catch {
      // Informational only — never fail a verification over it.
      return null;
    }
  }
}

function safeParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function statusOf(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const value = (body as Record<string, unknown>).status_cd;
  return value == null ? null : String(value);
}

/**
 * GSTN's error codes, reduced to something a seller can act on.
 *
 * The codes come from the developer portal's error-code list. Only the ones a
 * seller can actually hit during this handshake are mapped; anything else is
 * logged and shown as a generic failure, because inventing a specific
 * explanation for an unknown code sends people chasing the wrong fix.
 */
function mapError(body: unknown): GstFailureReason {
  const err = (body as { error?: { error_cd?: unknown; message?: unknown } } | null)?.error;
  const code = String(err?.error_cd ?? "").toUpperCase();
  const message = String(err?.message ?? "");

  switch (code) {
    case "AUTH158": // OTP entered is incorrect
    case "AUTH4033":
      return "invalid_otp";
    case "AUTH159": // OTP has expired
      return "otp_expired";
    case "AUTH160": // attempts exhausted
      return "too_many_attempts";
    case "AUTH152": // API access not enabled for this taxpayer
    case "AUTH153":
      return "api_access_disabled";
    case "AUTH102": // invalid username / not registered
    case "AUTH157":
      return "unknown_username";
    case "AUTH156": // too many OTP requests
      return "rate_limited";
    default:
      console.error("[gst] unmapped GSTN error %s: %s", code || "(none)", message);
      // Read the message as a last resort — GSPs sometimes pass a plain
      // description through with their own code in error_cd.
      if (/api access/i.test(message)) return "api_access_disabled";
      if (/otp/i.test(message) && /expir/i.test(message)) return "otp_expired";
      if (/otp/i.test(message)) return "invalid_otp";
      return "upstream_error";
  }
}

function blankIdentity(gstin: string): GstIdentity {
  return {
    gstin,
    legal_name: null,
    trade_name: null,
    constitution: null,
    taxpayer_type: null,
    registration_date: null,
    principal_address: null,
    status: null
  };
}

/** GSTN's Search Taxpayer payload to our shape. */
export function parseIdentity(gstin: string, payload: Record<string, unknown>): GstIdentity {
  const str = (key: string): string | null => {
    const value = payload[key];
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
  };
  return {
    gstin: str("gstin") ?? gstin,
    legal_name: str("lgnm"),
    trade_name: str("tradeNam"),
    constitution: str("ctb"),
    taxpayer_type: str("dty"),
    registration_date: str("rgdt"),
    principal_address: flattenAddress(payload.pradr),
    status: str("sts")
  };
}

/**
 * `pradr.addr` is a dozen separate fields (door, building, street, locality,
 * district, state, pincode), any of which can be empty. Joined into one line
 * because that is how the modal shows it and how it is stored for audit.
 */
function flattenAddress(pradr: unknown): string | null {
  if (!pradr || typeof pradr !== "object") return null;
  const addr = (pradr as { addr?: unknown }).addr;
  if (!addr || typeof addr !== "object") return null;
  const a = addr as Record<string, unknown>;
  const parts = ["bno", "bnm", "flno", "st", "loc", "city", "dst", "stcd", "pncd"]
    .map(k => (typeof a[k] === "string" ? (a[k] as string).trim() : ""))
    .filter(v => v.length > 0);
  // The same token often repeats across fields (locality and city both
  // "Ashoknagar"), which reads as a stutter in the modal.
  const seen = new Set<string>();
  const deduped = parts.filter(p => {
    const key = p.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return deduped.length > 0 ? deduped.join(", ") : null;
}
