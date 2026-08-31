import { expect, type Page } from "@playwright/test";

export const TEST_USERS = {
  admin: { email: "admin@tweekart.test", password: "tweekart123" },
  seller: { email: "seller@tweekart.test", password: "tweekart123" },
  b2b: { email: "buyer@tweekart.test", password: "tweekart123" },
  agent: { email: "agent@tweekart.test", password: "tweekart123" },
  customer: { email: "customer@tweekart.test", password: "tweekart123" }
} as const;

export type RoleKey = keyof typeof TEST_USERS;

export async function loginAs(page: Page, role: RoleKey) {
  const user = TEST_USERS[role];
  await page.goto("/login");
  await page.locator('input[type="email"]').fill(user.email);
  await page.locator('input[type="password"]').fill(user.password);
  await page.getByRole("button", { name: /^sign in$/i }).click();
  // Successful sign-in routes away from /login. Sign-in itself resolves in ~1s;
  // the wait is the App Router RSC navigation to the role home, which only
  // commits the URL once the destination has rendered (~20s on a slow dev box).
  await expect(page).not.toHaveURL(/\/login/, { timeout: 45_000 });
}

export const storageStatePath = (role: RoleKey) =>
  `playwright/.auth/${role}.json`;
