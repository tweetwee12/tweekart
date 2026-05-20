import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

test.use({ storageState: storageStatePath("seller") });

const PAGES = [
  "/seller/dashboard",
  "/seller/products",
  "/seller/orders",
  "/seller/earnings",
  "/seller/account"
];

for (const path of PAGES) {
  test(`seller can load ${path}`, async ({ page }) => {
    const res = await page.goto(path);
    expect(res?.ok()).toBeTruthy();
    await expect(page).not.toHaveURL(/\/login/);
  });
}

test("seller products API responds", async ({ request }) => {
  const res = await request.get("/api/seller/products");
  expect(res.status()).toBeLessThan(500);
  expect(res.status()).not.toBe(401);
  expect(res.status()).not.toBe(403);
});
