import "server-only";
import type { GstProvider } from "../provider";
import type { GstIdentity, GstOtpConfirmResult, GstOtpRequest, GstOtpStartResult } from "../types";
import { generateAppKey, newTxnId } from "../crypto";

/**
 * The adapter that runs when no GSP credentials are configured.
 *
 * GST verification cannot be exercised locally: a real handshake needs a GSP
 * contract, whitelisted static IPs, and a live taxpayer willing to receive an
 * OTP on their registered mobile. Without a stand-in, every developer and
 * every CI run would be blocked at the seller apply form, which now requires a
 * verified GSTIN — so the whole seller suite would be untestable.
 *
 * It accepts the code below and returns a fixed business. It is inert in
 * production by construction: `submitSellerApplication` refuses an application
 * whose verification was produced by this adapter unless NODE_ENV is
 * development, and every row it writes is stamped provider='mock' so a
 * misconfigured deploy is one query away from being spotted.
 */
export const MOCK_OTP = "123456";

/** The username the mock treats as "API access not enabled", to exercise that branch. */
const MOCK_BLOCKED_USERNAME = "noapiaccess";

/**
 * Refuse to do anything in production.
 *
 * Rejecting mock PROOFS at the apply gate (isTrustworthyVerification) is not
 * enough on its own, because by then the damage is done: the seller has been
 * shown a green "Verified" badge for a GSTIN they proved with 123456, a row
 * has been written, and — because gst_verifications is unique on the GSTIN —
 * that registration is now squatted and its real owner cannot claim it. Worse,
 * they only discover it at submit, as an error about something they did
 * correctly.
 *
 * So the mock refuses at the door. A production deploy with no GSP credentials
 * shows "GST verification isn't available right now", which is the truth.
 */
function unavailableInProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

export class MockGstProvider implements GstProvider {
  readonly name = "mock";

  async requestOtp({ username }: GstOtpRequest): Promise<GstOtpStartResult> {
    if (unavailableInProduction()) {
      console.error("[gst] no GSP credentials in production — refusing to mock a verification");
      return { ok: false, reason: "not_configured" };
    }
    // One unhappy path is reachable on purpose: the "switch on Manage API
    // Access" copy is the most fragile part of the modal and the easiest to
    // break without noticing, so it needs to be testable.
    if (username.trim().toLowerCase() === MOCK_BLOCKED_USERNAME) {
      return { ok: false, reason: "api_access_disabled" };
    }
    console.warn("[gst] MOCK provider: pretending GSTN sent an OTP. Use %s.", MOCK_OTP);
    return { ok: true, session: { app_key: generateAppKey(), txn: newTxnId() } };
  }

  async confirmOtp({ gstin, otp }: GstOtpRequest & { otp: string }): Promise<GstOtpConfirmResult> {
    if (unavailableInProduction()) return { ok: false, reason: "not_configured" };
    if (otp.trim() !== MOCK_OTP) return { ok: false, reason: "invalid_otp" };
    return { ok: true, identity: mockIdentity(gstin) };
  }

  async lookup(gstin: string): Promise<GstIdentity | null> {
    // Null rather than the fixed test business: showing a real seller someone
    // else's details as "from the GST department" would be worse than showing
    // nothing, and the modal handles a null preview.
    if (unavailableInProduction()) return null;
    return mockIdentity(gstin);
  }
}

function mockIdentity(gstin: string): GstIdentity {
  return {
    gstin,
    legal_name: "TWEEKART TEST TRADERS PRIVATE LIMITED",
    trade_name: "Tweekart Test Traders",
    constitution: "Private Limited Company",
    taxpayer_type: "Regular",
    registration_date: "01/07/2017",
    principal_address: "Ashoknagar Kalyangarh, North 24 Parganas, West Bengal, 743222",
    status: "Active"
  };
}
