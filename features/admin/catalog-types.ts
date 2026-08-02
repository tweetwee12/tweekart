// Client-safe types and validator for admin catalog products.
// NO "server-only" import — safe to use in Client Components.

// Admin-owned catalog product. NO price/stock/seller/sku — those are offer-level.
export type CatalogProductDraft = {
  name: string;
  description: string;
  category_slug: string;
  brand_slug?: string | null;      // optional; admin-owned reference data
  brand_name?: string | null;      // only sent when adding a brand not yet in the table
  condition: "new" | "refurbished";
  processor?: string | null;
  hsn_code?: string | null;        // one HSN per product (admin-owned, shared by all sellers)
  images: string[];
  specs: Record<string, string>;
};

export type ValidatedCatalogDraft =
  | { ok: true; value: CatalogProductDraft }
  | { ok: false; errors: Record<string, string> };

export function validateCatalogProductDraft(d: Partial<CatalogProductDraft>): ValidatedCatalogDraft {
  const errors: Record<string, string> = {};
  const name = (d.name ?? "").trim();
  const category_slug = (d.category_slug ?? "").trim();
  if (name.length < 2) errors.name = "Enter a product name.";
  if (!category_slug) errors.category_slug = "Enter a category slug.";
  if (d.condition !== "new" && d.condition !== "refurbished") errors.condition = "Pick a condition.";
  const hsn = (d.hsn_code ?? "").trim();
  if (!hsn) errors.hsn_code = "Required.";
  else if (!/^\d{4,8}$/.test(hsn)) errors.hsn_code = "HSN must be 4–8 digits.";
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name,
      description: (d.description ?? "").trim(),
      category_slug,
      brand_slug: (d.brand_slug ?? "")?.toString().trim() || null,
      brand_name: (d.brand_name ?? "")?.toString().trim() || null,
      condition: d.condition as "new" | "refurbished",
      processor: (d.processor ?? "")?.toString().trim() || null,
      hsn_code: hsn || null,
      images: Array.isArray(d.images) ? d.images : [],
      specs: d.specs && typeof d.specs === "object" ? d.specs : {}
    }
  };
}
