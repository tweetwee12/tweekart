import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

/**
 * Seller identity edits and their admin verification queue (migration 061).
 *
 * Deliberately read-only: the tests open the form and exercise the client-side
 * guards but never submit, because a submit would park a real pending request
 * in the admin queue. The guards are the part worth pinning anyway — the
 * PAN-inside-GSTIN rule is the one sellers get wrong.
 */

test.describe("seller", () => {
  test.use({ storageState: storageStatePath("seller") });

  test("account page shows the live business profile", async ({ page }) => {
    const res = await page.goto("/seller/account");
    expect(res?.ok()).toBeTruthy();
    await expect(page).not.toHaveURL(/\/login/);

    const card = page.locator("section").filter({ hasText: "Business profile" }).first();
    await expect(card.getByText("Business name")).toBeVisible();
    await expect(card.getByText("Contact phone")).toBeVisible();
    await expect(card.getByText("GSTIN")).toBeVisible();
    await expect(card.getByText("PAN", { exact: true })).toBeVisible();
  });

  test("editing validates PAN, phone and the PAN inside the GSTIN", async ({ page }) => {
    await page.goto("/seller/account");

    const edit = page.getByRole("button", { name: /edit details/i });
    // Hidden while a change is already awaiting verification — nothing to test then.
    test.skip((await edit.count()) === 0, "seller already has a pending change, or is suspended");
    await edit.click();

    const submit = page.getByRole("button", { name: /send for verification/i });
    // Untouched form = no change to verify.
    await expect(submit).toBeDisabled();

    const phone = page.getByRole("textbox", { name: /contact phone/i });
    const pan = page.getByRole("textbox", { name: /^PAN$/i });
    const gst = page.getByRole("textbox", { name: /gstin/i });

    // Once this seller has proved their GSTIN with the GST department the field
    // is read-only for good (migration 070), so the PAN-inside-GSTIN pairs
    // below cannot be typed. The rest of this test is about that interaction,
    // so there is nothing left to assert.
    test.skip(
      await gst.evaluate(el => (el as HTMLInputElement).readOnly),
      "seller has a verified GSTIN — the field is locked, so the mismatch rule is unreachable"
    );

    await phone.fill("1234567890"); // Indian mobiles start 6–9
    await expect(page.getByText("10 digits, starting 6–9")).toBeVisible();
    await expect(submit).toBeDisabled();
    await phone.fill("9876543210");

    await pan.fill("BADPAN");
    await expect(page.getByText("Format: ABCDE1234F")).toBeVisible();
    await expect(submit).toBeDisabled();

    // A valid PAN and a valid GSTIN that belongs to a DIFFERENT PAN: each field
    // passes on its own, and the pair still must not submit.
    await pan.fill("ABCDE1234F");
    await gst.fill("27ZZZZZ9999Z1Z5");
    await expect(page.getByText(/PAN inside this GSTIN doesn't match/i)).toBeVisible();
    await expect(submit).toBeDisabled();

    // Matching pair: characters 3–12 of the GSTIN are the PAN.
    await gst.fill("27ABCDE1234F1Z5");
    await expect(page.getByText(/PAN inside this GSTIN doesn't match/i)).toHaveCount(0);
    await expect(submit).toBeEnabled();

    // Leaving without sending must not change anything.
    await page.getByRole("button", { name: /^cancel$/i }).click();
    await expect(page.getByRole("button", { name: /edit details/i })).toBeVisible();
  });
});

test.describe("admin", () => {
  test.use({ storageState: storageStatePath("admin") });

  test("sellers page carries the verification queue", async ({ page }) => {
    const res = await page.goto("/admin/sellers");
    expect(res?.ok()).toBeTruthy();
    await expect(page.getByRole("heading", { name: "Detail changes to verify" })).toBeVisible();
  });
});

test.describe("guards", () => {
  test.use({ storageState: storageStatePath("customer") });

  test("a customer cannot queue a seller identity change", async ({ request }) => {
    const res = await request.post("/api/seller/profile", {
      data: { business_name: "Nope", contact_phone: "9876543210", pan_number: "ABCDE1234F" }
    });
    expect([401, 403]).toContain(res.status());
  });

  test("a customer cannot decide a verification request", async ({ request }) => {
    const res = await request.post(
      "/api/admin/sellers/profile-changes/00000000-0000-4000-8000-000000000000/decide",
      { data: { decision: "approve" } }
    );
    expect([401, 403]).toContain(res.status());
  });
});
