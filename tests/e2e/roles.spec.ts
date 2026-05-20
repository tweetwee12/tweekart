import { expect, test } from "@playwright/test";
import { storageStatePath, type RoleKey } from "./helpers/auth";

type RoleHomeCase = { role: RoleKey; path: string };

// Each role can reach its own dashboard.
const HOMES: RoleHomeCase[] = [
  { role: "admin", path: "/admin" },
  { role: "seller", path: "/seller/dashboard" },
  { role: "b2b", path: "/b2b/dashboard" },
  { role: "agent", path: "/agent/dashboard" },
  { role: "customer", path: "/account" }
];

for (const { role, path } of HOMES) {
  test.describe(`${role} home`, () => {
    test.use({ storageState: storageStatePath(role) });
    test(`${role} can reach ${path}`, async ({ page }) => {
      const res = await page.goto(path);
      expect(res?.ok()).toBeTruthy();
      await expect(page).not.toHaveURL(/\/login/);
    });
  });
}

// Cross-role gates: a customer cookie must not unlock privileged areas.
const FORBIDDEN_FOR_CUSTOMER = ["/admin", "/seller/dashboard", "/agent/dashboard"];

test.describe("customer cannot reach privileged areas", () => {
  test.use({ storageState: storageStatePath("customer") });
  for (const path of FORBIDDEN_FOR_CUSTOMER) {
    test(`customer is blocked from ${path}`, async ({ page }) => {
      await page.goto(path);
      // Acceptable outcomes: redirected to /login, to a role-specific
      // apply/onboarding flow, or an error page — anything that is NOT
      // the privileged route itself.
      await expect(page).not.toHaveURL(new RegExp(`^.*${path.replace(/\//g, "\\/")}$`));
    });
  }
});

// IDOR: hitting another user's order should not succeed.
test.describe("customer order IDOR guard", () => {
  test.use({ storageState: storageStatePath("customer") });
  test("cancel on a non-existent / not-yours order id does not 2xx", async ({ request }) => {
    const fakeId = "00000000-0000-0000-0000-000000000000";
    const res = await request.post(`/api/orders/${fakeId}/cancel`);
    expect(res.status()).toBeGreaterThanOrEqual(400);
  });
});
