import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

test.use({ storageState: storageStatePath("admin") });

const PAGES = [
  "/admin",
  "/admin/products",
  "/admin/orders",
  "/admin/sellers",
  "/admin/users",
  "/admin/cms",
  "/admin/footer",
  "/admin/coupons",
  "/admin/returns",
  "/admin/reviews",
  "/admin/finance",
  "/admin/audit",
  "/admin/b2b"
];

for (const path of PAGES) {
  test(`admin can load ${path}`, async ({ page }) => {
    const res = await page.goto(path);
    expect(res?.ok()).toBeTruthy();
    await expect(page).not.toHaveURL(/\/login/);
  });
}

test("admin dashboard API responds", async ({ request }) => {
  const res = await request.get("/api/admin/dashboard");
  expect(res.status()).toBeLessThan(500);
  expect(res.status()).not.toBe(401);
  expect(res.status()).not.toBe(403);
});
