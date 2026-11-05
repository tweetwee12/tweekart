import { expect, test, type Page } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";
import {
  gstRegisterFlags,
  gstRegisterVerdict,
  isInactiveGstStatus,
  type GstRegisterRecord
} from "../../lib/gst/register";

/**
 * GST register lookup (gstinapi.in, migration 101).
 *
 * The rules are pinned as plain functions. The form is driven against the
 * development stand-in in features/seller/gstin-register.ts, which answers by
 * the GSTIN's 13th character (8 → Cancelled, 9 → not registered, else Active)
 * and never writes to the shared database. Nothing here submits an application.
 */

function record(over: Partial<GstRegisterRecord> = {}): GstRegisterRecord {
  return {
    gstin: "19ABCDE1234F1Z5",
    found: true,
    legal_name: "MA TARA ENTERPRISES",
    trade_name: "Ma Tara Stores",
    status: "Active",
    taxpayer_type: "Regular",
    constitution: "Proprietorship",
    registration_date: "2019-04-01",
    cancellation_date: null,
    state_code: "19",
    address: "Ashoknagar, North 24 Parganas, West Bengal",
    pincode: "743222",
    block_status: "Unblocked",
    checked_at: new Date().toISOString(),
    ...over
  };
}

test.describe("GST register rules", () => {
  test("only cancelled, suspended or inactive registrations are refused", () => {
    expect(isInactiveGstStatus("Active")).toBe(false);
    expect(isInactiveGstStatus("Provisional")).toBe(false);
    expect(isInactiveGstStatus(null)).toBe(false);
    expect(isInactiveGstStatus("Cancelled")).toBe(true);
    expect(isInactiveGstStatus("Cancelled suo-moto")).toBe(true);
    expect(isInactiveGstStatus("Suspended")).toBe(true);
    expect(isInactiveGstStatus("Inactive")).toBe(true);

    expect(gstRegisterVerdict(record())).toBe("active");
    expect(gstRegisterVerdict(record({ status: "Cancelled" }))).toBe("inactive");
    expect(gstRegisterVerdict(record({ found: false }))).toBe("not_found");
  });

  test("a clean application raises no flags", () => {
    expect(gstRegisterFlags({ record: record(), businessName: "Ma Tara Stores", pickupState: "West Bengal" })).toEqual([]);
  });

  test("a borrowed GSTIN stands out: unrelated name, pickup in another state", () => {
    const flags = gstRegisterFlags({ record: record(), businessName: "Royal Mobile Hub", pickupState: "Bihar" });
    expect(flags.map(f => f.level)).toEqual(["warning", "warning"]);
    expect(flags[0].message).toMatch(/nothing in common/);
    expect(flags[1].message).toMatch(/registered in West Bengal.*pickup address is in Bihar/);
  });

  test("generic words alone do not count as a name match", () => {
    // "Enterprises" is in both, but says nothing about WHICH business.
    const flags = gstRegisterFlags({ record: record(), businessName: "Royal Enterprises", pickupState: "West Bengal" });
    expect(flags).toHaveLength(1);
    expect(flags[0].message).toMatch(/nothing in common/);
  });

  test("the same name typed differently is not flagged", () => {
    // The first live check: typed "ALAMIN DRESSESSS", register "AL AMIN DRESSES"
    // under the proprietor's own legal name. Joined words and extra letters.
    const alamin = record({ legal_name: "GIYASUDDIN SARDAR", trade_name: "AL AMIN DRESSES" });
    expect(gstRegisterFlags({ record: alamin, businessName: "ALAMIN DRESSESSS", pickupState: "West Bengal" })).toEqual([]);
    // One letter off.
    expect(gstRegisterFlags({ record: record(), businessName: "Ma Tarra Stores", pickupState: "West Bengal" })).toEqual([]);
    // But two generic words run together still say nothing.
    const generic = gstRegisterFlags({ record: record({ legal_name: "X Y PRIVATE LIMITED", trade_name: null }), businessName: "Royal Private Limited" });
    expect(generic).toHaveLength(1);
  });

  test("nothing distinctive typed means nothing to compare, so no flag", () => {
    expect(gstRegisterFlags({ record: record(), businessName: "Traders", pickupState: null })).toEqual([]);
  });

  test("cancelled and unregistered GSTINs are danger flags", () => {
    const cancelled = gstRegisterFlags({ record: record({ status: "Cancelled", cancellation_date: "2025-03-31" }) });
    expect(cancelled[0]).toEqual({ level: "danger", message: expect.stringMatching(/Cancelled since 31 Mar 2025/) });

    const missing = gstRegisterFlags({ record: record({ found: false, legal_name: null, trade_name: null }) });
    expect(missing).toEqual([{ level: "danger", message: expect.stringMatching(/Not on the GST register/) }]);
  });
});

test.describe("GST register API", () => {
  test("refuses anonymous callers — every fresh answer costs a credit", async ({ request }) => {
    const res = await request.get("/api/seller/gst/register?gstin=19ABCDE1234F1Z5");
    expect(res.status()).toBe(401);
  });

  test("admin re-check is admin-only", async ({ request }) => {
    const res = await request.post("/api/admin/sellers/gstin-check", { data: { gstin: "19ABCDE1234F1Z5" } });
    expect([401, 403]).toContain(res.status());
  });
});

const PENDING = "customer already has a pending application — run: node _dbtools/_ref-cleanup.mjs";

async function openPlainGstField(page: Page) {
  await page.goto("/seller/apply");
  test.skip(/\/seller\/apply\/pending/.test(page.url()), PENDING);
  // The migration-100 switch off means seller accounts are Google only, and
  // the email test login is shown "Sign up with Google to sell", not the form.
  test.skip(
    (await page.getByRole("heading", { name: /sign up with google to sell/i }).count()) > 0,
    "seller sign-up is Google-only (migration 100 switch off) — the email test account gets no form"
  );
  const gst = page.getByPlaceholder("15-character GSTIN");
  // The lookup shows only under the plain field, i.e. with the 087 OTP switch
  // off — which is how production runs today.
  test.skip((await gst.count()) === 0, "GST OTP verification is switched on — the plain GSTIN field is not shown");
  return gst;
}

test.describe("seller apply form — GST register", () => {
  test.use({ storageState: storageStatePath("customer") });

  test("shows whose registration an active GSTIN is", async ({ page }) => {
    const gst = await openPlainGstField(page);
    await gst.fill("19ABCDE1234F1Z5");
    await expect(page.getByText(/Registered to/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/TWEEKART TEST TRADERS PRIVATE LIMITED/)).toBeVisible();
  });

  test("blocks a cancelled GSTIN before submit", async ({ page }) => {
    const gst = await openPlainGstField(page);
    // 13th character 8 → the stand-in answers Cancelled.
    await gst.fill("19ABCDE1234F8Z5");
    await expect(page.getByText(/is cancelled on the GST register/i)).toBeVisible({ timeout: 20_000 });

    await page.getByRole("button", { name: /submit application/i }).click();
    await expect(page.getByText(/is cancelled on the GST register/i)).toBeVisible();
    await expect(page).toHaveURL(/\/seller\/apply$/);
  });

  test("blocks a GSTIN that is not on the register", async ({ page }) => {
    const gst = await openPlainGstField(page);
    // 13th character 9 → the stand-in answers "not registered".
    await gst.fill("19ABCDE1234F9Z5");
    await expect(page.getByText(/isn't on the GST register/i)).toBeVisible({ timeout: 20_000 });
  });
});
