import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

test.use({ storageState: storageStatePath("agent") });

// The referred-sellers list lives at /agent/sellers; there has never been an
// /agent/referrals page, which this list asserted until 2026-09-17.
const PAGES = [
  "/agent/dashboard",
  "/agent/sellers",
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
