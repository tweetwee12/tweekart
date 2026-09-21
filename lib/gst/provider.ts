import "server-only";
import type { GstIdentity, GstOtpConfirmResult, GstOtpRequest, GstOtpSession, GstOtpStartResult } from "./types";
import { GstnProvider } from "./providers/gstn";
import { MockGstProvider } from "./providers/mock";

/**
 * One interface, any GSP.
 *
 * Direct access to developer.gst.gov.in is restricted to licensed GST Suvidha
 * Providers — a signed GSTN agreement, whitelisted static IPs, an annual fee.
 * Everyone else reaches the same APIs by reselling through one (Vayana,
 * Sandbox, Masters India, ClearTax, Signzy, Deepvue…), and they differ only at
 * the edges: base URL, a couple of extra auth headers, and how they surface
 * GSTN's error codes. The handshake itself — OTPREQUEST, then AUTHTOKEN with
 * the OTP encrypted under our app key — is GSTN's and identical everywhere.
 *
 * So the adapter boundary sits here, and picking a GSP later is an env change
 * plus (at most) a header block, not a rewrite of the seller flow.
 */
export interface GstProvider {
  /** Recorded on the verified row, so a 'mock' row in production is visible. */
  readonly name: string;

  /** Ask GSTN to text and email an OTP to the contacts on this GSTIN. */
  requestOtp(input: GstOtpRequest): Promise<GstOtpStartResult>;

  /** Exchange the OTP for an auth token, proving the seller holds the account. */
  confirmOtp(input: GstOtpRequest & { otp: string; session: GstOtpSession }): Promise<GstOtpConfirmResult>;

  /**
   * Public Search Taxpayer lookup — no OTP, no taxpayer involvement.
   *
   * Never proof of anything: it answers for any GSTIN, including one copied
   * off somebody else's invoice. It is here purely so the modal can show "is
   * this your business?" before asking the seller to go and switch on API
   * access. An adapter without it returns null and the modal skips that step.
   */
  lookup(gstin: string): Promise<GstIdentity | null>;
}

let cached: GstProvider | null = null;

/**
 * The configured provider.
 *
 * GST_PROVIDER picks the adapter explicitly. Unset means "GSTN when its
 * credentials are present, mock otherwise", which keeps local dev and CI
 * working with no secrets while letting production fail loudly if someone
 * deploys without them — see isMockProvider(), which the apply path refuses
 * to accept outside development.
 */
export function gstProvider(): GstProvider {
  if (cached) return cached;
  const explicit = process.env.GST_PROVIDER?.trim().toLowerCase();
  const wantsMock = explicit === "mock" || (!explicit && process.env.GST_MOCK === "1");
  const wantsGstn = explicit === "gstn" || (!explicit && !wantsMock && !!process.env.GSTN_CLIENT_ID);
  cached = wantsGstn ? new GstnProvider() : new MockGstProvider();
  return cached;
}

/** True when nothing real is wired up — the apply path refuses this in prod. */
export function isMockProvider(): boolean {
  return gstProvider().name === "mock";
}

/** Test seam: forget the memoised adapter after changing env. */
export function resetGstProvider(): void {
  cached = null;
}

export type { GstIdentity, GstOtpConfirmResult, GstOtpRequest, GstOtpSession, GstOtpStartResult };
