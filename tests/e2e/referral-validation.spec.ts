import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";
import { SELLER_AGREEMENT_VERSION } from "../../lib/policies";

/**
 * Apply-time agent referral-code validation (validateSellerReferralCode).
 *
 * Exercised through POST /api/seller/apply rather than the UI: the apply form
 * no longer has a referral-code field, so the only way in is the API, which
 * still accepts `referral_code` and is what an agent-assisted signup would
 * call. An earlier version of this spec drove the form by input position and
 * had silently rotted — the indices it used pointed at the wrong fields (and
 * at the nav search box) long before anyone noticed.
 *
 * The invalid-code cases return before any DB write. The valid-code case
 * creates a real pending application on the live DB; re-running needs a clean
 * slate, so every test here skips when the applicant already has one, and
 * `node _dbtools/_ref-cleanup.mjs` resets it.
 */

const AGENT_CODE = "TK-AGENT1"; // agent@tweekart.test's referral code (from DB)

/**
 * A GSTIN per persona, because gst_verifications is unique on the GSTIN: two
 * logins cannot prove the same one, which is the point of the constraint.
 * Characters 3–12 are the PAN the application declares, so the pair satisfies
 * the PAN-inside-GSTIN rule without these tests having to think about it.
 */
const IDENTITY = {
  customer: { gstin: "27ABCDE1234F1Z5", pan: "ABCDE1234F" },
  agent: { gstin: "27ZZZZZ9999Z1Z5", pan: "ZZZZZ9999Z" }
} as const;

function applicationBody(referral: string, who: keyof typeof IDENTITY) {
  return {
    business_name: "E2E Referral Check",
    contact_phone: "9999999999",
    alternate_phone: "9888888888",
    contact_email: "e2e-referral@tweekart.test",
    gst_number: IDENTITY[who].gstin,
    pan_number: IDENTITY[who].pan,
    pickup_address: {
      line1: "1 Test Street",
      city: "Mumbai",
      district: "Mumbai",
      state: "Maharashtra",
      pincode: "400001"
    },
    referral_code: referral,
    agreement_accepted: true,
    agreement_version: SELLER_AGREEMENT_VERSION
  };
}

/**
 * Prove the GSTIN through the mock GST provider.
 *
 * A real seller does this by switching on API access at gst.gov.in and keying
 * the OTP the GST department texts them; locally there is no GSP contract and
 * no live taxpayer, so lib/gst/providers/mock.ts stands in and accepts 123456.
 * Required here because submitSellerApplication now refuses an unproven GSTIN
 * — without it every assertion below would stop at `gst_not_verified` and
 * never reach the referral check these tests are about.
 *
 * Idempotent: re-proving the same GSTIN refreshes the existing row, so the
 * suite can be re-run without a cleanup step.
 */
async function verifyGstin(request: APIRequestContext, who: keyof typeof IDENTITY) {
  const otp = await request.post("/api/seller/gst/otp", {
    data: { gstin: IDENTITY[who].gstin, username: `e2e${who}user` }
  });
  expect(otp.status(), await otp.text()).toBe(200);

  const verified = await request.post("/api/seller/gst/verify", { data: { otp: "123456" } });
  expect(verified.status(), await verified.text()).toBe(200);
}

async function apply(request: APIRequestContext, referral: string, who: keyof typeof IDENTITY) {
  await verifyGstin(request, who);
  const res = await request.post("/api/seller/apply", { data: applicationBody(referral, who) });
  return { status: res.status(), body: await res.json() };
}

/**
 * submitSellerApplication() short-circuits on `already_pending` BEFORE it ever
 * reaches the referral check, so a leftover application makes every assertion
 * below meaningless. /seller/apply redirects to /seller/apply/pending in
 * exactly that case, which is the cheapest way to ask without DB access.
 */
async function hasPendingApplication(page: Page) {
  await page.goto("/seller/apply");
  return /\/seller\/apply\/pending/.test(page.url());
}

const CLEAN_SLATE = "applicant already has a pending application — run: node _dbtools/_ref-cleanup.mjs";

test.describe("referral validation — customer applicant", () => {
  // Serial: the valid-code test creates the pending application that would
  // make the unknown-code test skip, so it has to run second.
  test.describe.configure({ mode: "serial" });
  test.use({ storageState: storageStatePath("customer") });

  test("rejects an unknown referral code", async ({ page, request }) => {
    test.skip(await hasPendingApplication(page), CLEAN_SLATE);

    const { status, body } = await apply(request, "TK-ZZZZZZ", "customer");
    expect(status).toBe(409);
    expect(body).toMatchObject({ ok: false, reason: "referral_code_not_found" });

    // Nothing was written, so the form is still reachable.
    expect(await hasPendingApplication(page)).toBe(false);
  });

  test("accepts a valid referral code and creates the application", async ({ page, request }) => {
    test.skip(await hasPendingApplication(page), CLEAN_SLATE);

    const { status, body } = await apply(request, AGENT_CODE, "customer");
    expect(status).toBe(200);
    expect(body).toMatchObject({ ok: true });

    // The application is now pending, which the apply page reflects by redirecting.
    expect(await hasPendingApplication(page)).toBe(true);
  });
});

test.describe("referral validation — agent applicant", () => {
  test.use({ storageState: storageStatePath("agent") });

  test("rejects the applicant's own referral code", async ({ page, request }) => {
    test.skip(await hasPendingApplication(page), CLEAN_SLATE);

    // The agent's own GSTIN, not the customer's — gst_verifications is unique
    // on the GSTIN, so reusing the customer's would fail as `gstin_taken`
    // before the self-referral check this test is about.
    const { status, body } = await apply(request, AGENT_CODE, "agent");
    expect(status).toBe(409);
    expect(body).toMatchObject({ ok: false, reason: "referral_self_referral" });
  });
});
