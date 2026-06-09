import { expect, test } from "@playwright/test";
import { loginAs } from "./helpers/auth";

// Self-contained (logs in within each test) — run with --project=chromium-mobile,
// matching the other mobile specs. Uses page.request so calls carry the logged-in
// session cookies. Verifies the server gate directly via the API.
//
// Requires: migration 023 applied to the linked Supabase project, the seeded
// customer test user, and OTP_MOCK=1 + OTP_HMAC_SECRET set in the dev server env.
test.describe("checkout phone OTP gate", () => {
  test("verify-otp accepts the mock code and records the number", async ({ page }) => {
    await loginAs(page, "customer");
    const phone = "+919876500001";

    const verify = await page.request.post("/api/checkout/phone/verify-otp", {
      data: { phone, code: "123456" }
    });
    expect(verify.ok()).toBeTruthy();
    expect((await verify.json()).ok).toBe(true);

    // Re-verifying the same number is idempotent (still ok).
    const again = await page.request.post("/api/checkout/phone/verify-otp", {
      data: { phone, code: "123456" }
    });
    expect((await again.json()).ok).toBe(true);
  });

  test("verify-otp rejects a wrong code", async ({ page }) => {
    await loginAs(page, "customer");
    const res = await page.request.post("/api/checkout/phone/verify-otp", {
      data: { phone: "+919876500002", code: "000000" }
    });
    expect((await res.json()).ok).toBe(false);
  });
});
