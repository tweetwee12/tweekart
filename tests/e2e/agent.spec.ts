import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

test.use({ storageState: storageStatePath("agent") });

const PAGES = [
  "/agent/dashboard",
  "/agent/referrals",
  "/agent/earnings",
  "/agent/withdrawals",
  "/agent/account"
];

for (const path of PAGES) {
  test(`agent can load ${path}`, async ({ page }) => {
    const res = await page.goto(path);
    expect(res?.ok()).toBeTruthy();
    await expect(page).not.toHaveURL(/\/login/);
  });
}

test("agent profile API responds", async ({ request }) => {
  const res = await request.get("/api/agent/profile");
  expect(res.status()).toBeLessThan(500);
  expect(res.status()).not.toBe(401);
  expect(res.status()).not.toBe(403);
});
