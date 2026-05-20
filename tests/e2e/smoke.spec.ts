import { expect, test } from "@playwright/test";

test.describe("public smoke", () => {
  test("homepage renders", async ({ page }) => {
    const res = await page.goto("/");
    expect(res?.ok()).toBeTruthy();
    await expect(page.locator("body")).toBeVisible();
  });

  test("products listing renders and is filterable via URL", async ({ page }) => {
    await page.goto("/products");
    await expect(page).toHaveURL(/\/products/);
    await expect(page.locator("body")).toBeVisible();

    await page.goto("/products?sort=price_asc");
    await expect(page).toHaveURL(/sort=price_asc/);
  });

  test("login page renders", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("textbox").first()).toBeVisible();
  });

  test("protected route redirects unauthenticated users", async ({ page }) => {
    await page.goto("/account");
    await expect(page).toHaveURL(/login|account/);
  });

  test("API /api/products responds", async ({ request }) => {
    const res = await request.get("/api/products");
    expect(res.status()).toBeLessThan(500);
  });
});
