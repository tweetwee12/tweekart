// Deleting a seller account from the admin panel (migration 072).
//
// Everything here is NON-DESTRUCTIVE on purpose. Dev and production share one
// Supabase project, so a test that actually deleted a seller would delete a
// real one on every run. What it covers is the part worth guarding: that the
// button and its confirmation exist, and that the route refuses anything short
// of an exact confirmation — those refusals change nothing, so they are safe to
// fire at a live seller as often as we like.
//
// The destructive path is rehearsed instead by `node _dbtools/apply-072.mjs`,
// which runs delete_seller_account() against a real clean seller inside a
// transaction it always rolls back, and asserts no orphaned rows are left
// anywhere in the database.
import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

test.use({ storageState: storageStatePath("admin") });

// The sellers table prints each seller's user_id under the business name.
async function firstSeller(page: import("@playwright/test").Page) {
  await page.goto("/admin/sellers");
  const row = page.locator("table tbody tr").first();
  await expect(row).toBeVisible({ timeout: 60_000 });
  const name = (await row.locator("td").first().locator("div").first().textContent())?.trim() ?? "";
  const id = (await row.locator("td").first().locator("div").nth(1).textContent())?.trim() ?? "";
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  return { id, name };
}

test("every seller row offers Delete alongside Suspend", async ({ page }) => {
  await page.goto("/admin/sellers");
  const row = page.locator("table tbody tr").first();
  await expect(row).toBeVisible({ timeout: 60_000 });
  await expect(row.getByRole("button", { name: /^delete /i })).toBeVisible();
  await expect(row.getByRole("button", { name: /suspend/i })).toBeVisible();
});

test("the dialog stays disarmed until the business name is typed exactly", async ({ page }) => {
  const { name } = await firstSeller(page);
  await page.locator("table tbody tr").first().getByRole("button", { name: /^delete /i }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/cannot be undone/i)).toBeVisible();

  const confirmButton = dialog.getByRole("button", { name: /^delete seller$/i });
  await expect(confirmButton).toBeDisabled();

  // A near-miss must not arm it — this is the guard against deleting the wrong
  // seller from a list where several names look alike.
  await dialog.locator("#seller-delete-confirm").fill(name.slice(0, Math.max(1, name.length - 1)));
  await expect(confirmButton).toBeDisabled();

  await dialog.locator("#seller-delete-confirm").fill(name);
  await expect(confirmButton).toBeEnabled();

  // Leave without deleting anything.
  await dialog.getByRole("button", { name: /^cancel$/i }).click();
  await expect(dialog).toBeHidden();
});

test("the route refuses a request with no confirmation, and a wrong one", async ({ page, request }) => {
  const { id } = await firstSeller(page);

  const noConfirm = await request.delete(`/api/admin/sellers/${id}`, { data: {} });
  expect(noConfirm.status()).toBe(400);
  expect((await noConfirm.json()).reason).toBe("confirm_required");

  const wrongName = await request.delete(`/api/admin/sellers/${id}`, {
    data: { confirm: "definitely not this seller" }
  });
  expect(wrongName.status()).toBe(400);
  expect((await wrongName.json()).reason).toBe("confirm_mismatch");

  // Still there — a refused delete must not have touched anything. Scoped to
  // the desktop table: the same row is also rendered as a mobile card, which is
  // present but hidden at this viewport.
  await page.goto("/admin/sellers");
  await expect(page.locator("table tbody").getByText(id, { exact: true })).toBeVisible({ timeout: 60_000 });
});

test("a seller is never deletable by a non-admin", async ({ page, browser }) => {
  const { id } = await firstSeller(page);
  // Fresh context: no admin cookies at all.
  const anon = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const res = await anon.request.delete(`/api/admin/sellers/${id}`, { data: { confirm: "anything" } });
  expect(res.status()).toBe(403);
  await anon.close();
});
