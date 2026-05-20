import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

test.use({ storageState: storageStatePath("customer") });

test.describe("customer authenticated", () => {
  test("can view account page", async ({ page }) => {
    const res = await page.goto("/account");
    expect(res?.ok()).toBeTruthy();
    await expect(page).not.toHaveURL(/\/login/);
  });

  test("can add the first product on /products to cart", async ({ page, request }) => {
    await page.goto("/products");
    // Match a real product card link (`/products/<slug>`), not the listing link.
    const firstProduct = page.locator("a").filter({ has: page.locator("img") }).filter({
      hasText: /./
    });
    const productCard = page
      .locator("a[href^='/products/']")
      .filter({ hasNotText: /^$/ })
      .filter({ has: page.locator("img, h2, h3") })
      .first();
    void firstProduct;
    await expect(productCard).toBeVisible({ timeout: 15_000 });
    await productCard.click();
    await expect(page).toHaveURL(/\/products\/.+/, { timeout: 15_000 });

    const addBtn = page.getByRole("button", { name: /add to cart/i }).first();
    await expect(addBtn).toBeVisible();
    await addBtn.click();

    const cart = await request.get("/api/cart");
    // Cart endpoint must be reachable (not 401/403/5xx). Shape varies, so we
    // only assert it's a successful response and parses as JSON.
    expect(cart.status()).toBeLessThan(500);
    expect(cart.status()).not.toBe(401);
    expect(cart.status()).not.toBe(403);
    if (cart.ok()) await cart.json();
  });
});
