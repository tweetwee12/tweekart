/**
 * Shared GST verification types.
 *
 * No "server-only" here on purpose: the verification modal renders the
 * business GSTN returned, so GstIdentity has to cross to the client. Nothing
 * secret is in these shapes — no app key, no auth token, no SEK.
 */

/** A business as the GST department describes it. */
export type GstIdentity = {
  gstin: string;
  /** Registered legal name (GSTN `lgnm`). */
  legal_name: string | null;
  /** Trading name, often the one customers know (GSTN `tradeNam`). */
  trade_name: string | null;
  /** Proprietorship, Private Limited Company, … (GSTN `ctb`). */
  constitution: string | null;
  /** Regular, Composition, … (GSTN `dty`). */
  taxpayer_type: string | null;
  /** Registration date, as GSTN formats it — dd/mm/yyyy (GSTN `rgdt`). */
  registration_date: string | null;
  /** Principal place of business, flattened to one line (GSTN `pradr`). */
  principal_address: string | null;
  /** Active, Cancelled, Suspended, … (GSTN `sts`). */
  status: string | null;
};

/**
 * Why a verification attempt failed, in terms the seller-facing UI can explain.
 * Deliberately a closed set: GSTN's own error codes are many and cryptic
 * ("AUTH103", "RETOTPREQUEST"), and each adapter maps them onto these.
 */
export type GstFailureReason =
  /** No provider credentials configured — our problem, never the seller's. */
  | "not_configured"
  /** GSTN says this username does not exist, or does not hold this GSTIN. */
  | "unknown_username"
  /** The taxpayer has not switched on My Profile → Manage API Access. */
  | "api_access_disabled"
  /** Wrong OTP. */
  | "invalid_otp"
  /** OTP expired, or GSTN dropped the handshake — start again. */
  | "otp_expired"
  /** Too many wrong codes against one OTP. */
  | "too_many_attempts"
  /** GSTN rate-limited the username (it caps OTP requests). */
  | "rate_limited"
  /** GSTN unreachable, 5xx, or a response we could not parse. */
  | "upstream_error";

export type GstOtpRequest = {
  gstin: string;
  /** The taxpayer's gst.gov.in portal username. Never their password. */
  username: string;
  /** End-user IP for GSTN's `ip-usr` header. */
  ip: string;
};

/** What an adapter hands back after OTPREQUEST, to be resumed at confirm time. */
export type GstOtpSession = {
  /** Base64 AES-256 key. Server-side secret — never serialised to a client. */
  app_key: string;
  txn: string;
};

export type GstOtpStartResult = { ok: true; session: GstOtpSession } | { ok: false; reason: GstFailureReason };

export type GstOtpConfirmResult =
  | { ok: true; identity: GstIdentity }
  | { ok: false; reason: GstFailureReason };
