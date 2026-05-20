import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

test.use({ storageState: storageStatePath("b2b") });

const PAGES = ["/b2b/dashboard", "/b2b/products", "/b2b/cart", "/b2b/orders", "/b2b/account"];

for (const path of PAGES) {
  test(`b2b buyer can load ${path}`, async ({ page }) => {
    const res = await page.goto(path);
    expect(res?.ok()).toBeTruthy();
    await expect(page).not.toHaveURL(/\/login/);
  });
}

test("b2b products API responds", async ({ request }) => {
  const res = await request.get("/api/b2b/products");
  expect(res.status()).toBeLessThan(500);
  expect(res.status()).not.toBe(401);
  expect(res.status()).not.toBe(403);
});
