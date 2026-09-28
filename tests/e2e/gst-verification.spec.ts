import { expect, test, type APIRequestContext } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

/**
 * GSTIN ownership verification (migration 070) and the locks built on it.
 *
 * Driven through the API rather than the modal. The modal's three steps are
 * mostly instructions for something the seller does on gst.gov.in, and the
 * rules worth pinning — one GSTIN per account, one account per GSTIN, an
 * unproven GSTIN cannot open a seller account — all live on the server, which
 * is also the only place an attacker would go.
 *
 * Locally there is no GSP contract and no live taxpayer to receive an OTP, so
 * lib/gst/providers/mock.ts stands in and accepts 123456. That adapter is
 * refused outside development (isTrustworthyVerification), so these tests
 * describe the real rules, not a shortcut around them.
 */

const OTP = "123456";
// Chars 3–12 are the PAN, which is what makes this a well-formed GSTIN.
const CUSTOMER_GSTIN = "27ABCDE1234F1Z5";
const AGENT_GSTIN = "27ZZZZZ9999Z1Z5";

async function requestOtp(request: APIRequestContext, gstin: string, username = "e2etestuser") {
  const res = await request.post("/api/seller/gst/otp", { data: { gstin, username } });
  return { status: res.status(), body: await res.json() };
}

async function submitOtp(request: APIRequestContext, otp: string) {
  const res = await request.post("/api/seller/gst/verify", { data: { otp } });
  return { status: res.status(), body: await res.json() };
}

test.describe("GST verification — the handshake", () => {
  test.use({ storageState: storageStatePath("customer") });

  test("rejects a malformed GSTIN before bothering the GST department", async ({ request }) => {
    const { status, body } = await requestOtp(request, "NOTAGSTIN");
    expect(status).toBe(400);
    expect(body).toMatchObject({ ok: false, reason: "invalid_gstin" });
  });

  test("rejects a username that is not a GST portal username", async ({ request }) => {
    // Under 8 characters. Caught before the request goes out, because GSTN
    // rate-limits OTP requests per username and a typo should not spend one.
    const { status, body } = await requestOtp(request, CUSTOMER_GSTIN, "short");
    expect(status).toBe(400);
    expect(body).toMatchObject({ ok: false, reason: "invalid_username" });
  });

  test("explains when API access is switched off at gst.gov.in", async ({ request }) => {
    // The one failure the seller has to fix on the government portal rather
    // than in our form, so it gets its own reason instead of a generic error.
    const { status, body } = await requestOtp(request, CUSTOMER_GSTIN, "noapiaccess");
    expect(status).toBe(400);
    expect(body).toMatchObject({ ok: false, reason: "api_access_disabled" });
  });

  test("refuses an OTP when no handshake is in progress", async ({ request }) => {
    // Cancels any session this file's other tests left open, so the assertion
    // is about the missing handshake and not about a stale one.
    await submitOtp(request, OTP);
    await submitOtp(request, "000000");
    await submitOtp(request, "000000");
    await submitOtp(request, "000000");
    await submitOtp(request, "000000");
    await submitOtp(request, "000000");

    const { body } = await submitOtp(request, OTP);
    expect(body.ok).toBe(false);
    expect(["no_session", "too_many_attempts", "session_expired"]).toContain(body.reason);
  });

  test("rejects a wrong OTP, then accepts the right one", async ({ request }) => {
    expect((await requestOtp(request, CUSTOMER_GSTIN)).status).toBe(200);

    const wrong = await submitOtp(request, "000000");
    expect(wrong.status).toBe(400);
    expect(wrong.body).toMatchObject({ ok: false, reason: "invalid_otp" });

    const right = await submitOtp(request, OTP);
    expect(right.status, JSON.stringify(right.body)).toBe(200);
    expect(right.body.verification).toMatchObject({ gstin: CUSTOMER_GSTIN });
    // The proof never carries the handshake secrets back to the browser.
    expect(right.body.verification).not.toHaveProperty("app_key");
    expect(right.body.verification).not.toHaveProperty("txn");
  });

  test("reports the verified GSTIN afterwards", async ({ request }) => {
    const res = await request.get("/api/seller/gst/verify");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.verification).toMatchObject({ gstin: CUSTOMER_GSTIN });
  });
});

test.describe("GST verification — one GSTIN per account", () => {
  test.use({ storageState: storageStatePath("customer") });

  test("refuses a second, different GSTIN once one is verified", async ({ request }) => {
    // The rule this whole feature exists for: a verified business cannot bolt
    // a second registration onto the same seller account.
    expect((await requestOtp(request, CUSTOMER_GSTIN)).status).toBe(200);
    expect((await submitOtp(request, OTP)).status).toBe(200);

    const second = await requestOtp(request, "29AAACB1111C1ZB");
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ ok: false, reason: "already_verified" });
  });

  test("allows re-proving the same GSTIN", async ({ request }) => {
    // A refresh, not an addition — it must not trip the one-GSTIN rule, or a
    // seller whose details changed at GSTN could never update them.
    expect((await requestOtp(request, CUSTOMER_GSTIN)).status).toBe(200);
    const again = await submitOtp(request, OTP);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.verification).toMatchObject({ gstin: CUSTOMER_GSTIN });
  });
});

test.describe("GST verification — one account per GSTIN", () => {
  test.use({ storageState: storageStatePath("agent") });

  test("refuses a GSTIN another account has already verified", async ({ request }) => {
    // Runs as the agent login against the customer's GSTIN. Skips rather than
    // fails if the agent has already verified its own: the one-GSTIN rule then
    // answers first, which is a different (and also correct) refusal.
    const mine = await request.get("/api/seller/gst/verify");
    const existing = (await mine.json()).verification;
    test.skip(
      !!existing && existing.gstin !== CUSTOMER_GSTIN,
      "agent login already holds its own verified GSTIN — run the suite against a clean DB"
    );

    const { status, body } = await requestOtp(request, CUSTOMER_GSTIN);
    expect(status).toBe(409);
    expect(body).toMatchObject({ ok: false, reason: "gstin_taken" });
  });
});

test.describe("GST verification — the apply gate", () => {
  test.use({ storageState: storageStatePath("customer") });

  test("refuses an application whose GSTIN was never verified", async ({ request }) => {
    // A GSTIN this account has not proved, sent straight to the API. The form
    // would not allow it; the API is what actually has to refuse it.
    const res = await request.post("/api/seller/apply", {
      data: {
        business_name: "E2E Unverified GSTIN",
        contact_phone: "9999999999",
        alternate_phone: "9888888888",
        contact_email: "e2e-gst@tweekart.test",
        gst_number: AGENT_GSTIN,
        pan_number: "ZZZZZ9999Z",
        pickup_address: {
          line1: "1 Test Street",
          city: "Mumbai",
          district: "Mumbai",
          state: "Maharashtra",
          pincode: "400001"
        },
        agreement_accepted: true,
        agreement_version: (await import("../../lib/policies")).SELLER_AGREEMENT_VERSION
      }
    });
    expect(res.status()).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, reason: "gst_not_verified" });
  });

  test("refuses an application with no GSTIN at all", async ({ request }) => {
    const res = await request.post("/api/seller/apply", {
      data: {
        business_name: "E2E No GSTIN",
        contact_phone: "9999999999",
        alternate_phone: "9888888888",
        contact_email: "e2e-gst@tweekart.test",
        pan_number: "ABCDE1234F",
        pickup_address: {
          line1: "1 Test Street",
          city: "Mumbai",
          district: "Mumbai",
          state: "Maharashtra",
          pincode: "400001"
        },
        agreement_accepted: true,
        agreement_version: (await import("../../lib/policies")).SELLER_AGREEMENT_VERSION
      }
    });
    // Caught by the route's required-fields check, before the feature module.
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, reason: "bad_request" });
  });
});

test.describe("GST verification — endpoints are not public", () => {
  test("every GST route refuses an anonymous caller", async ({ request }) => {
    // No storageState: this context carries no session at all. The lookup
    // matters most — left open it would be a free GSTIN-lookup endpoint
    // running on our GSP quota.
    for (const call of [
      request.post("/api/seller/gst/otp", { data: { gstin: CUSTOMER_GSTIN, username: "e2etestuser" } }),
      request.post("/api/seller/gst/verify", { data: { otp: OTP } }),
      request.get(`/api/seller/gst/lookup?gstin=${CUSTOMER_GSTIN}`),
      request.get("/api/seller/gst/verify")
    ]) {
      const res = await call;
      expect(res.status()).toBe(401);
    }
  });
});
