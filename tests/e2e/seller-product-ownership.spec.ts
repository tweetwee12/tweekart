import { expect, test } from "@playwright/test";
import { validateProductDraft, type ProductDraft } from "@/features/seller/types";
import { storageStatePath } from "./helpers/auth";

// A seller may only edit their own listings — including the listing's
// variants, which set its stock (a trigger sums them, migration 046) and its
// checkout price (place_order takes the variant's price over the listing's,
// migration 047). Server-side guards only: nothing here changes a real listing.

const NO_SUCH_PRODUCT = "00000000-0000-4000-8000-000000000003";

const DRAFT: Partial<ProductDraft> = {
  name: "Ownership test listing",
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

const variant = (price: number | null) => ({
  attributes: { size: "M" },
  sku: null,
  price,
  mrp: null,
  stock: 5,
  images: []
});

test.describe("variant prices", () => {
  test("a variant priced at zero is refused", () => {
    const res = validateProductDraft({ ...DRAFT, variants: [variant(0)] });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.variants).toMatch(/price/i);
  });

  test("a negative variant price is refused", () => {
    const res = validateProductDraft({ ...DRAFT, variants: [variant(-50)] });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.variants).toMatch(/price/i);
  });

  test("a positive variant price, or none at all, passes", () => {
    expect(validateProductDraft({ ...DRAFT, variants: [variant(499)] }).ok).toBe(true);
    expect(validateProductDraft({ ...DRAFT, variants: [variant(null)] }).ok).toBe(true);
  });
});

test.describe("editing a listing that is not yours", () => {
  test.use({ storageState: storageStatePath("seller") });

  test("is a 404, not a silent success", async ({ request }) => {
    const res = await request.patch(`/api/seller/products/${NO_SUCH_PRODUCT}`, { data: DRAFT });
    expect(res.status()).toBe(404);
    expect((await res.json()).reason).toBe("not_found");
  });
});
