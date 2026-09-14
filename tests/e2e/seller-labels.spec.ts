import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

test.use({ storageState: storageStatePath("seller") });

/**
 * Bulk shipping labels. The risk this covers is not "does the route exist" but
 * "does a label actually carry the four things a parcel cannot ship without":
 * a destination, a scannable code, the contents, and the amount to collect.
 */

test("orders page offers bulk label printing", async ({ page }) => {
  const res = await page.goto("/seller/orders");
  expect(res?.ok()).toBeTruthy();

  // The select-all box only renders when at least one order can actually be
  // labelled — an account whose orders are all cancelled has nothing to pack.
  const selectAll = page.getByRole("checkbox", { name: /select every order/i });
  test.skip((await selectAll.count()) === 0, "seller test account has no labellable orders");

  // Select-all ticks every labellable order and reveals the bulk bar.
  await selectAll.check();
  await expect(page.getByText(/\d+ orders? selected/)).toBeVisible();
  await page.getByRole("link", { name: /print labels/i }).click();
  await expect(page).toHaveURL(/\/seller\/orders\/labels\?ids=/);
});

test("label sheet carries destination, barcode, contents and totals", async ({ page }) => {
  const res = await page.goto("/seller/orders/labels");
  expect(res?.ok()).toBeTruthy();
  await expect(page).not.toHaveURL(/\/login/);

  const labels = page.locator(".tk-label");
  const count = await labels.count();
  test.skip(count === 0, "seller test account has no orders to label");

  // The pick list is what makes bulk printing worth doing — it has to aggregate.
  await expect(page.getByRole("heading", { name: "Pick list" })).toBeVisible();

  const first = labels.first();
  await expect(first.getByText("Deliver to")).toBeVisible();
  // A scannable Code 128 symbol, not just the order number as text.
  await expect(first.locator('svg[aria-label^="Barcode"]')).toBeVisible();
  await expect(first.getByText("Delivery charge")).toBeVisible();
  await expect(first.getByText(/Incl\. GST \d+%/)).toBeVisible();
  await expect(first.getByText("Total", { exact: true })).toBeVisible();
  // Every parcel states its payment terms one way or the other.
  await expect(first.getByText(/PREPAID|Collect \(COD\)/)).toBeVisible();
  await expect(first.getByText("If undelivered, return to")).toBeVisible();
});

test("a seller cannot label an order they have no line in", async ({ page }) => {
  // A well-formed but foreign order id resolves to an empty sheet rather than
  // another seller's consignee details.
  await page.goto("/seller/orders/labels?ids=00000000-0000-4000-8000-000000000000");
  await expect(page.locator(".tk-label")).toHaveCount(0);
  await expect(page.getByText(/No labellable orders here/)).toBeVisible();
});
