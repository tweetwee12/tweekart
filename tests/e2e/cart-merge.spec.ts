import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

// Verifies the guest-cart → login merge at the server-contract level: posting the
// guest lines to /api/cart/merge (exactly what the client does after login, from
// LoginCartMerge / the login page) lands them in the user's DB cart.
//
// Uses the saved authenticated customer session so we don't fight the UI login on
// this very slow dev server. Run:
//   npx playwright test tests/e2e/cart-merge.spec.ts --project=chromium
test.use({ storageState: storageStatePath("customer") });

test.describe("guest cart persists through login", () => {
  test("merged guest lines land in the authenticated DB cart", async ({ page }) => {
    // A seeded, in-stock product — the thing the guest "had in their cart".
    const productId = "02e90257-5dc8-4457-beec-412ae08cfe8f"; // FRONTECH MYSTIC

    // Sanity: confirm it's genuinely buyable (same hydration the guest cart uses).
    const v = await page.request.post("/api/cart/validate", { data: { lines: [{ product_id: productId, qty: 1 }] } });
    expect(v.ok()).toBeTruthy();
    const guestCart = await v.json();
    const guestLine = (guestCart.lines ?? []).find((l: { product_id: string }) => l.product_id === productId);
    expect(guestLine?.product, "guest product should hydrate (buyable)").toBeTruthy();
    expect(guestLine?.blocks_checkout).toBeFalsy();

    // Confirm the saved session is authenticated (merge requires a real user).
    const merge = await page.request.post("/api/cart/merge", { data: { lines: [{ product_id: productId, qty: 1 }] } });
    expect(merge.status(), "merge must be authenticated (401 means the saved session expired)").not.toBe(401);
    expect(merge.ok()).toBeTruthy();
    const mergeBody = await merge.json();
    expect(mergeBody.ok, "merge should report ok").toBeTruthy();

    // The merged product is now in the user's server-side cart.
    const res = await page.request.get("/api/cart");
    expect(res.ok()).toBeTruthy();
    const data = await res.json();
    const ids = (data.lines ?? []).map((l: { product_id: string }) => l.product_id);
    expect(ids, "merged guest product should be present in the DB cart").toContain(productId);
  });
});
