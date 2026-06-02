import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

test.describe("seller catalog picker", () => {
  test.use({ storageState: storageStatePath("seller") });

  test("add-product page renders the chooser", async ({ page }) => {
    const res = await page.goto("/seller/products/new");
    expect(res?.ok()).toBeTruthy();
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByText("Pick from catalog")).toBeVisible();
    await expect(page.getByText("Create from scratch")).toBeVisible();
  });

  test("catalog API returns templates first", async ({ request }) => {
    const res = await request.get("/api/seller/catalog");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(Array.isArray(body.items)).toBe(true);
    // Curated templates must sort before non-templates: no false followed by a true.
    const flags = body.items.map(
      (t: { is_catalog_template: boolean }) => t.is_catalog_template
    );
    const firstFalse = flags.indexOf(false);
    if (firstFalse !== -1) {
      expect(flags.slice(firstFalse).every((f: boolean) => f === false)).toBe(true);
    }
  });
});

test.describe("catalog API is seller-gated", () => {
  // Explicit empty state so this describe block is genuinely unauthenticated
  // regardless of any project-level defaulting.
  test.use({ storageState: { cookies: [], origins: [] } });

  test("anonymous is rejected", async ({ request }) => {
    const res = await request.get("/api/seller/catalog");
    expect([401, 403]).toContain(res.status());
  });
});

test.describe("admin catalog toggle", () => {
  test.use({ storageState: storageStatePath("admin") });

  test("toggle endpoint rejects a non-existent product with 400 or 404", async ({
    request,
  }) => {
    // A nil UUID is guaranteed not to exist / not to be approved, so the guard
    // must return 400 (not_approved) or 404 (not_found) — never 200.
    const res = await request.post(
      "/api/admin/products/00000000-0000-0000-0000-000000000000/catalog",
      { data: { on: true } }
    );
    expect([400, 404]).toContain(res.status());
  });
});
