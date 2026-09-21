import { expect, test } from "@playwright/test";
import { packageErrors } from "@/features/seller/types";
import { storageStatePath } from "./helpers/auth";

// Every product needs its packed box size and weight (delivery is priced and
// booked on them). Server-side guards only: nothing here changes a real listing.

const NO_SUCH_PRODUCT = "00000000-0000-4000-8000-000000000002";
const GOOD = {
  package_size: "small",
  package_length_cm: 20,
  package_width_cm: 15,
  package_height_cm: 10,
  package_weight_kg: 0.5
};

test.describe("package rules", () => {
  test("a complete package passes", () => {
    expect(packageErrors(GOOD)).toEqual({});
  });

  test("each missing or impossible field is named", () => {
    expect(Object.keys(packageErrors({}))).toEqual([
      "package_size",
      "package_length_cm",
      "package_width_cm",
      "package_height_cm",
      "package_weight_kg"
    ]);
    expect(packageErrors({ ...GOOD, package_weight_kg: 0 })).toHaveProperty("package_weight_kg");
    expect(packageErrors({ ...GOOD, package_length_cm: 500 })).toHaveProperty("package_length_cm");
    expect(packageErrors({ ...GOOD, package_size: "huge" as never })).toHaveProperty("package_size");
  });
});

test.describe("package-only update API — seller", () => {
  test.use({ storageState: storageStatePath("seller") });

  test("an incomplete package is refused with the fields to fix", async ({ request }) => {
    const res = await request.post(`/api/seller/products/${NO_SUCH_PRODUCT}/package`, { data: { package_size: "small" } });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.reason).toBe("invalid");
    expect(body.errors).toHaveProperty("package_weight_kg");
  });

  test("a product that is not the seller's is not found", async ({ request }) => {
    const res = await request.post(`/api/seller/products/${NO_SUCH_PRODUCT}/package`, { data: GOOD });
    expect(res.status()).toBe(404);
  });

  test("the quick-fix page loads", async ({ page }) => {
    await page.goto("/seller/products/package");
    await expect(page.getByRole("heading", { name: "Add package sizes" })).toBeVisible();
  });
});

test.describe("delivery estimate in the product form", () => {
  test.use({ storageState: storageStatePath("seller") });
  const BOX = { weight_kg: 0.5, length_cm: 20, width_cm: 15, height_cm: 10, price: 900 };

  test("quotes delivery from the seller's pickup pincode to sample destinations", async ({ request }) => {
    const res = await request.post("/api/seller/shipping-estimate", { data: BOX });
    const body = await res.json();
    test.skip(!body.ok && body.reason === "not_configured", "Ekart not connected here");
    expect(res.status()).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.rows.length).toBeGreaterThanOrEqual(2);
    expect(body.rows[0].pincode).toBe(body.pickup_pincode);
    for (const r of body.rows) {
      if (r.online != null && r.cod != null) expect(r.cod).toBeGreaterThanOrEqual(r.online);
    }
  });

  test("an unfinished box is not quoted", async ({ request }) => {
    const res = await request.post("/api/seller/shipping-estimate", { data: { ...BOX, weight_kg: 0 } });
    expect(res.status()).toBe(422);
    expect((await res.json()).reason).toBe("invalid");
  });
});

test.describe("delivery estimate — not a seller", () => {
  test.use({ storageState: storageStatePath("customer") });

  test("a customer cannot use the seller estimate", async ({ request }) => {
    const res = await request.post("/api/seller/shipping-estimate", { data: { weight_kg: 1, length_cm: 1, width_cm: 1, height_cm: 1 } });
    expect([401, 403]).toContain(res.status());
    expect((await request.post("/api/admin/shipping-estimate", { data: {} })).status()).toBe(403);
  });
});

test.describe("package-only update API — not a seller", () => {
  test.use({ storageState: storageStatePath("customer") });

  test("a customer cannot set a product's package", async ({ request }) => {
    const res = await request.post(`/api/seller/products/${NO_SUCH_PRODUCT}/package`, { data: GOOD });
    expect([401, 403]).toContain(res.status());
  });
});

test.describe("approval needs a package", () => {
  test.use({ storageState: storageStatePath("admin") });

  test("approving an unknown product is a 404, not a silent success", async ({ request }) => {
    const res = await request.post(`/api/admin/products/${NO_SUCH_PRODUCT}/approve`);
    expect(res.status()).toBe(404);
  });

  test("admin can list products with no package size", async ({ page }) => {
    await page.goto("/admin/products?status=no_package");
    await expect(page.getByRole("link", { name: "No package size" })).toBeVisible();
  });
});
