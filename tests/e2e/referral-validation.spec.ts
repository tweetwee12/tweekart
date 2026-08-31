import { expect, test, type Page } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

// End-to-end coverage for apply-time agent referral-code validation.
// Drives the real seller-apply UI → /api/seller/apply → validateSellerReferralCode.
// The invalid-code cases return before any DB write; the valid-code case creates
// a pending application on the live DB, cleaned up by _dbtools/_ref-cleanup.mjs.

const AGENT_CODE = "TK-AGENT1"; // agent@tweekart.test's referral code (from DB)

// Fill the required application fields. Inputs are ordered:
// [business, phone, gst, line1, city, state, pincode, referral]
async function fillRequired(page: Page, referral: string) {
  const inputs = page.locator("form input");
  await inputs.nth(0).fill("E2E Test Traders");
  await inputs.nth(1).fill("9999999999");
  await inputs.nth(3).fill("1 Test Street");
  await inputs.nth(4).fill("Mumbai");
  await inputs.nth(5).fill("Maharashtra");
  await inputs.nth(6).fill("400001");
  await inputs.nth(7).fill(referral);
}

test.describe("referral validation — customer applicant", () => {
  test.describe.configure({ mode: "serial" });
  test.use({ storageState: storageStatePath("customer") });

  test("rejects an unknown referral code at apply time (no submit)", async ({ page }) => {
    await page.goto("/seller/apply");
    await fillRequired(page, "TK-ZZZZZZ");
    await page.getByRole("button", { name: /submit application/i }).click();

    await expect(page.getByText(/don't recognise this referral code/i)).toBeVisible();
    // Stays on the form — the application was NOT created.
    await expect(page).toHaveURL(/\/seller\/apply$/);
  });

  test("accepts a valid referral code and submits", async ({ page }) => {
    await page.goto("/seller/apply");
    await fillRequired(page, AGENT_CODE);
    await page.getByRole("button", { name: /submit application/i }).click();

    await expect(page).toHaveURL(/\/seller\/apply\/pending/, { timeout: 15_000 });
  });
});

test.describe("referral validation — agent applicant (self-referral)", () => {
  test.use({ storageState: storageStatePath("agent") });

  test("rejects the applicant's own referral code", async ({ page }) => {
    await page.goto("/seller/apply");
    await fillRequired(page, AGENT_CODE);
    await page.getByRole("button", { name: /submit application/i }).click();

    await expect(page.getByText(/can't use your own referral code/i)).toBeVisible();
    await expect(page).toHaveURL(/\/seller\/apply$/);
  });
});
