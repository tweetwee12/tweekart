import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

// The header CTA is desktop-only (lg+); the phone surface uses MobileTabBar.
test.skip(({ isMobile }) => !!isMobile, "Header seller CTA is desktop-only");

const cta = (page: import("@playwright/test").Page) =>
  // "banner" is the sticky top nav — the cart drawer has its own <header>.
  page.getByRole("banner").getByRole("link", { name: /become a seller/i });

test("guests see the seller CTA in the header", async ({ page }) => {
  await page.goto("/");
  await expect(cta(page)).toBeVisible();
  await expect(cta(page)).toHaveAttribute("href", "/sell");
});

test.describe("customer", () => {
  test.use({ storageState: storageStatePath("customer") });
  test("a customer without a seller account still sees the CTA", async ({ page }) => {
    await page.goto("/");
    await expect(cta(page)).toBeVisible();
  });
});

test.describe("seller", () => {
  test.use({ storageState: storageStatePath("seller") });
  test("someone who already sells never sees the CTA", async ({ page }) => {
    await page.goto("/");
    // The storefront HTML is cached with the CTA in it (the layout reads no
    // cookies), so "hidden" can only mean the client resolved the role and
    // dropped it — wait for the header, then for the CTA to go.
    await expect(page.getByRole("banner").getByRole("link", { name: /^account$/i })).toBeVisible();
    await expect(cta(page)).toBeHidden();
  });
});
