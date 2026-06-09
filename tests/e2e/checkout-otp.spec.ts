import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

// Runs in mock mode (OTP_MOCK=1, code 123456). Verifies the server gate directly
// via the API — independent of UI selectors that may shift.
//
// Requires: migration 023 applied to the linked Supabase project, and
// OTP_MOCK=1 + OTP_HMAC_SECRET set in the dev server's env.
test.use({ storageState: storageStatePath("customer") });

test.describe("checkout phone OTP gate", () => {
  test("verify-otp accepts the mock code and records the number", async ({ request }) => {
    const phone = "+919876500001";
    const verify = await request.post("/api/checkout/phone/verify-otp", {
      data: { phone, code: "123456" }
    });
    expect(verify.ok()).toBeTruthy();
    expect((await verify.json()).ok).toBe(true);

    // Re-verifying the same number is idempotent (still ok).
    const again = await request.post("/api/checkout/phone/verify-otp", {
      data: { phone, code: "123456" }
    });
    expect((await again.json()).ok).toBe(true);
  });

  test("verify-otp rejects a wrong code", async ({ request }) => {
    const res = await request.post("/api/checkout/phone/verify-otp", {
      data: { phone: "+919876500002", code: "000000" }
    });
    const body = await res.json();
    expect(body.ok).toBe(false);
  });
});
