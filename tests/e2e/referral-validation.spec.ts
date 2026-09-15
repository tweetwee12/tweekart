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

function applicationBody(referral: string) {
  return {
    business_name: "E2E Referral Check",
    contact_phone: "9999999999",
    contact_email: "e2e-referral@tweekart.test",
    // No GSTIN: it's optional, and leaving it out keeps the PAN-inside-GSTIN
    // rule out of the way of what these tests are actually about.
    pan_number: "ABCDE1234F",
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

async function apply(request: APIRequestContext, referral: string) {
  const res = await request.post("/api/seller/apply", { data: applicationBody(referral) });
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

    const { status, body } = await apply(request, "TK-ZZZZZZ");
    expect(status).toBe(409);
    expect(body).toMatchObject({ ok: false, reason: "referral_code_not_found" });

    // Nothing was written, so the form is still reachable.
    expect(await hasPendingApplication(page)).toBe(false);
  });

  test("accepts a valid referral code and creates the application", async ({ page, request }) => {
    test.skip(await hasPendingApplication(page), CLEAN_SLATE);

    const { status, body } = await apply(request, AGENT_CODE);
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

    const { status, body } = await apply(request, AGENT_CODE);
    expect(status).toBe(409);
    expect(body).toMatchObject({ ok: false, reason: "referral_self_referral" });
  });
});
