import { expect, test } from "@playwright/test";
import type { ProductDraft } from "@/features/seller/types";
import { storageStatePath } from "./helpers/auth";

// A listing's HSN code must be a real one from the CBIC master (migration 076):
// it prints on tax invoices. validateProductDraft() only checks "4–8 digits",
// which let 22 live listings in with numbers that are not HSN codes at all.
// Server-side only, against a product id that does not exist — the refusal
// comes before any lookup, and the accepted case ends in a 404. Nothing here
// creates or changes a listing (dev and prod share one database).

const NO_SUCH_PRODUCT = "00000000-0000-4000-8000-000000000003";

const DRAFT: Partial<ProductDraft> = {
  name: "HSN master test listing",
  description: "Never saved: the product id below does not exist.",
  category_slug: "accessories",
  condition: "new",
  channel: "b2c",
  base_price: 999,
  discount_price: null,
  stock: 5,
  images: ["https://example.com/a.jpg"],
  videos: [],
  specs: {},
  hsn_code: "8471",
  package_size: "small",
  package_length_cm: 20,
  package_width_cm: 15,
  package_height_cm: 10,
  package_weight_kg: 0.5,
  variants: null
};

// 62089100 passes "4–8 digits" but is not a code; its real parent is 620891.
const NOT_A_CODE = "62089100";

test.describe("as a seller", () => {
  test.use({ storageState: storageStatePath("seller") });

  test("a code that is not in the HSN list is refused on the field", async ({ request }) => {
    const res = await request.patch(`/api/seller/products/${NO_SUCH_PRODUCT}`, { data: { ...DRAFT, hsn_code: NOT_A_CODE } });
    expect(res.status()).toBe(400);
    expect((await res.json()).errors?.hsn_code).toMatch(/not in the government's HSN list/);
  });

  test("a code from the list gets past the check", async ({ request }) => {
    const res = await request.patch(`/api/seller/products/${NO_SUCH_PRODUCT}`, { data: DRAFT });
    expect(res.status()).toBe(404);
  });
});

test.describe("as an admin", () => {
  test.use({ storageState: storageStatePath("admin") });

  test("the same rule applies to an admin edit", async ({ request }) => {
    const res = await request.patch(`/api/admin/products/${NO_SUCH_PRODUCT}`, { data: { ...DRAFT, hsn_code: NOT_A_CODE } });
    expect(res.status()).toBe(400);
    expect((await res.json()).errors?.hsn_code).toMatch(/not in the government's HSN list/);
  });
});
