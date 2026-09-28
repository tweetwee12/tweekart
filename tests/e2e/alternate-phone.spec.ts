import { test, expect } from "@playwright/test";
import { checkAlternatePhone } from "@/lib/phone";
import { validateAddress } from "@/features/addresses/types";

// Migration 090: a second phone for every delivery address and every seller.
// Ekart refuses an alternate equal to the main phone, so that is part of the rule.

test.describe("checkAlternatePhone", () => {
  test("accepts a different mobile and stores its bare 10 digits", () => {
    expect(checkAlternatePhone("+91 74790-50172", "9830012345")).toEqual({ ok: true, value: "7479050172" });
    expect(checkAlternatePhone("07479050172", null)).toEqual({ ok: true, value: "7479050172" });
  });

  test("refuses a missing, malformed or repeated number", () => {
    expect(checkAlternatePhone("", "9830012345")).toMatchObject({ ok: false, code: "required" });
    expect(checkAlternatePhone("12345", "9830012345")).toMatchObject({ ok: false, code: "invalid" });
    expect(checkAlternatePhone("5830012345", "9830012345")).toMatchObject({ ok: false, code: "invalid" });
    // The same number written differently is still the same number.
    expect(checkAlternatePhone("+91 98300 12345", "9830012345")).toMatchObject({ ok: false, code: "same" });
  });
});

test.describe("validateAddress", () => {
  const base = {
    label: "Home",
    name: "Asha",
    phone: "9830012345",
    line1: "4 Lake Road",
    city: "Kolkata",
    state: "West Bengal",
    pincode: "700029"
  };

  test("requires the alternate phone", () => {
    const r = validateAddress(base);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.alternate_phone).toBe("Required");
  });

  test("refuses an alternate equal to the phone", () => {
    const r = validateAddress({ ...base, alternate_phone: "+919830012345" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.alternate_phone).toMatch(/different/);
  });

  test("keeps a valid alternate as 10 digits", () => {
    const r = validateAddress({ ...base, alternate_phone: "74790 50172" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.alternate_phone).toBe("7479050172");
  });
});

test.describe("alternate phone routes are guarded", () => {
  test("PATCH /api/addresses/[id] needs a signed-in customer", async ({ request }) => {
    const res = await request.patch("/api/addresses/00000000-0000-0000-0000-000000000000", {
      data: { alternate_phone: "7479050172" }
    });
    expect(res.status()).toBe(401);
  });

  test("POST /api/seller/alternate-phone needs a seller", async ({ request }) => {
    const res = await request.post("/api/seller/alternate-phone", { data: { alternate_phone: "7479050172" } });
    expect([401, 403]).toContain(res.status());
  });
});
