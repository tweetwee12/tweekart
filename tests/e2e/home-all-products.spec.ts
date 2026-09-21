import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

// The "show all products on the home page" switch (migration 071) and the
// paging the feed under it relies on.
//
// Deliberately read-only about the switch itself: dev and production share one
// Supabase project, so a test that flipped it would change the live home page
// for as long as it ran. The rendering of both modes is covered by
// getHomePage()'s two branches plus the checks below; what a test can safely
// assert is that the control is there, and that the paging contract the feed
// depends on holds.

test.describe("all-products feed paging", () => {
  test("pageSize is honoured and clamped", async ({ request }) => {
    const fifty = await request.get("/api/products?page=1&pageSize=50");
    expect(fifty.ok()).toBeTruthy();
    const first = await fifty.json();
    // A store with fewer than 50 live products can't prove much here.
    expect(first.total).toBeGreaterThan(0);
    expect(first.items.length).toBe(Math.min(50, first.total));

    // Anyone can call this route, so an outsized page size must be clamped
    // rather than answered.
    const huge = await request.get("/api/products?page=1&pageSize=5000");
    const hugeBody = await huge.json();
    expect(hugeBody.items.length).toBeLessThanOrEqual(50);

    // Garbage must fall back to the default page size, not poison the range.
    const junk = await request.get("/api/products?page=abc&pageSize=xyz");
    expect(junk.ok()).toBeTruthy();
    const junkBody = await junk.json();
    expect(junkBody.items.length).toBeLessThanOrEqual(24);
  });

  test("consecutive pages never repeat a product", async ({ request }) => {
    const res1 = await request.get("/api/products?page=1&pageSize=50&sort=relevance");
    const page1 = await res1.json();
    test.skip(page1.total <= 50, "needs more than one page of live products");

    const res2 = await request.get("/api/products?page=2&pageSize=50&sort=relevance");
    const page2 = await res2.json();

    const ids = new Set<string>(page1.items.map((p: { id: string }) => p.id));
    const overlap = page2.items.filter((p: { id: string }) => ids.has(p.id));
    // Both pages share a sort key with plenty of ties (rating_avg), so this
    // only holds because listProducts adds `id` as a deterministic tiebreaker.
    expect(overlap).toEqual([]);
  });

  test("the home feed JSON matches the switch", async ({ request }) => {
    const res = await request.get("/api/cms/home");
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    // The config row is a setting, never a section a client should try to render.
    expect(body.sections.map((s: { kind: string }) => s.kind)).not.toContain("home_mode");
    expect(body).toHaveProperty("all_products");
    if (body.all_products) {
      // Switch on: kept kinds only, and a first page for the feed. The category
      // tiles are deliberately in that set — with the rails hidden they are the
      // only route from the home page into a category.
      expect(
        body.sections.every((s: { kind: string }) =>
          ["hero", "dual_banner", "category_strip"].includes(s.kind)
        )
      ).toBe(true);
      expect(body.sections.some((s: { kind: string }) => s.kind === "category_strip")).toBe(true);
      expect(body.all_products.page_size).toBe(50);
      expect(body.all_products.products.length).toBeLessThanOrEqual(50);

      // The feed's own first page must be the SAME query the client uses for
      // page 2 onwards, in the same order — if the two disagree, the grid
      // silently mixes two orderings at the 50-product seam. This is also the
      // guard against the feed drifting back to rating order, which on a
      // whole-catalogue page just looks like a random jumble.
      const direct = await request.get(
        `/api/products?page=1&pageSize=50&sort=${body.all_products.sort}`
      );
      const expected = await direct.json();
      expect(body.all_products.products.map((p: { id: string }) => p.id)).toEqual(
        expected.items.map((p: { id: string }) => p.id)
      );
    }
  });
});

test.describe("admin CMS control", () => {
  test.use({ storageState: storageStatePath("admin") });

  test("the switch is on the CMS page", async ({ page }) => {
    await page.goto("/admin/cms");
    const card = page.locator("section", { hasText: "Home page layout" }).first();
    await expect(card).toBeVisible();
    await expect(card.getByText("Show all products on the home page")).toBeVisible();
    await expect(card.locator('input[type="checkbox"]')).toHaveCount(1);
    await expect(card.locator("#home-mode-title")).toBeVisible();
    await expect(card.locator("#home-mode-sort")).toBeVisible();
    await expect(card.getByRole("button", { name: /save layout/i })).toBeVisible();
  });
});
