import { expect, test, type Page } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";
import { SELLER_AGREEMENT_VERSION } from "../../lib/policies";

/**
 * The seller application form (/seller/apply) and its agreement gate.
 *
 * Deliberately never completes a submit: a successful one parks a real pending
 * application on the live DB (see referral-validation.spec.ts for the one test
 * that accepts that cost). The client guards and the server-side gate are the
 * parts worth pinning — an applicant must not be able to reach a seller account
 * without an agreement acceptance on record.
 */

const PENDING = "customer already has a pending application — run: node _dbtools/_ref-cleanup.mjs";

// /seller/apply redirects to /seller/apply/pending when an application is
// already in flight, so there is no form to drive.
async function openApplyForm(page: Page) {
  await page.goto("/seller/apply");
  test.skip(/\/seller\/apply\/pending/.test(page.url()), PENDING);
}

test.describe("seller apply form", () => {
  test.use({ storageState: storageStatePath("customer") });

  test("blocks submission until the seller agreement is accepted", async ({ page }) => {
    await openApplyForm(page);

    const accept = page.getByRole("checkbox");
    await expect(accept).not.toBeChecked();

    await page.getByRole("button", { name: /submit application/i }).click();
    await expect(page.getByText(/accept the seller agreement to continue/i)).toBeVisible();
    // Blocked client-side: still on the form, nothing submitted.
    await expect(page).toHaveURL(/\/seller\/apply$/);

    await accept.check();
    await expect(accept).toBeChecked();
    await expect(page.getByText(/accept the seller agreement to continue/i)).toHaveCount(0);
  });

  test("links the agreement, terms and privacy policy without losing the form", async ({ page }) => {
    await openApplyForm(page);

    // Every field lives in component state, so these have to open in a new tab
    // — an in-tab navigation would discard whatever has been typed.
    for (const [name, href] of [
      [/seller policy & agreement/i, "/seller-policy"],
      [/terms of service/i, "/terms"],
      [/privacy policy/i, "/privacy"]
    ] as const) {
      const link = page.getByRole("link", { name });
      await expect(link).toHaveAttribute("href", href);
      await expect(link).toHaveAttribute("target", "_blank");
    }
  });

  test("flags a PAN that does not match the GSTIN", async ({ page }) => {
    await openApplyForm(page);

    const gst = page.getByRole("textbox", { name: /gst number/i });
    const pan = page.getByRole("textbox", { name: /pan number/i });

    // Once this account has verified a GSTIN with the GST department the field
    // is locked to it for good (migration 070), so there is no mismatch left to
    // type. Another spec in this suite verifies one against the shared customer
    // login, and _ref-cleanup.mjs clears pending applications but not proof —
    // correctly, since the proof outlives any one application.
    test.skip(
      await gst.evaluate(el => (el as HTMLInputElement).readOnly),
      "customer already has a verified GSTIN — the field is locked, so no mismatch is reachable"
    );

    // A complete GSTIN auto-fills the PAN it carries at characters 3–12.
    await gst.fill("22AAAAA0000A1Z5");
    await expect(pan).toHaveValue("AAAAA0000A");

    // Overtyping it with a different PAN is the mismatch sellers actually hit.
    await pan.fill("ZZZZZ9999Z");
    await page.getByRole("button", { name: /submit application/i }).click();
    await expect(page.getByText(/doesn't match the PAN inside the GSTIN/i)).toBeVisible();
    await expect(page).toHaveURL(/\/seller\/apply$/);
  });
});

/**
 * The server has to enforce acceptance too — the API is reachable without the
 * form, and the application row is the record we would rely on in a dispute.
 * Both cases return before the `already_pending` check, so they are safe to run
 * against any DB state and never write.
 */
test.describe("seller apply API — agreement gate", () => {
  test.use({ storageState: storageStatePath("customer") });

  const body = {
    business_name: "E2E Agreement Check",
    contact_phone: "9999999999",
    alternate_phone: "9888888888",
    contact_email: "e2e-agreement@tweekart.test",
    // Present only to clear the route's required-fields check (GSTIN became
    // mandatory in migration 070). It is never verified, and it does not need
    // to be: every assertion below returns on the agreement or the pincode,
    // both of which are checked before the GSTIN proof is looked up.
    gst_number: "27ABCDE1234F1Z5",
    pan_number: "ABCDE1234F",
    pickup_address: {
      line1: "1 Test Street",
      city: "Mumbai",
      district: "Mumbai",
      state: "Maharashtra",
      pincode: "400001"
    }
  };

  test("rejects an application that did not accept the agreement", async ({ request }) => {
    const res = await request.post("/api/seller/apply", {
      data: { ...body, agreement_version: SELLER_AGREEMENT_VERSION }
    });
    expect(res.status()).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, reason: "agreement_not_accepted" });
  });

  test("rejects acceptance of a superseded agreement revision", async ({ request }) => {
    const res = await request.post("/api/seller/apply", {
      data: { ...body, agreement_accepted: true, agreement_version: "1970-01-01" }
    });
    expect(res.status()).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, reason: "agreement_outdated" });
  });

  // The pickup pincode becomes the seller's courier origin on approval, and
  // sellers_pickup_pincode_check rejects a leading zero — so the application
  // must too. Also returns before any write.
  test("rejects a pickup pincode that is not a valid PIN", async ({ request }) => {
    const res = await request.post("/api/seller/apply", {
      data: {
        ...body,
        pickup_address: { ...body.pickup_address, pincode: "012345" },
        agreement_accepted: true,
        agreement_version: SELLER_AGREEMENT_VERSION
      }
    });
    expect(res.status()).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, reason: "invalid_pincode" });
  });
});
