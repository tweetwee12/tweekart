import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

// Brands and categories are admin-owned reference data. These helpers are the
// single place product/catalog write paths resolve a slug to its id.

// Existing-only resolve. Returns null for an empty or unknown slug. Used by
// seller/agent paths, which may reference brands but must NOT create them.
export async function resolveBrandIdBySlug(slug: string | null | undefined): Promise<string | null> {
  const s = (slug ?? "").trim();
  if (!s) return null;
  const { data } = await supabaseAdmin().from("brands").select("id").eq("slug", s).maybeSingle();
  return data?.id ?? null;
}

// Resolve a brand slug to its id, creating the brand if it doesn't exist yet
// (admin "Add new brand" path only). Service-role insert — callers MUST already
// be behind requireAdmin(). `name` is the display label for a new brand; falls
// back to the slug.
export async function resolveOrCreateBrand(
  slug: string | null | undefined,
  name: string | null | undefined
): Promise<string | null> {
  const s = (slug ?? "").trim();
  if (!s) return null;
  const admin = supabaseAdmin();
  const { data: found } = await admin.from("brands").select("id").eq("slug", s).maybeSingle();
  if (found?.id) return found.id;
  const { data: created, error } = await admin
    .from("brands")
    .insert({ slug: s, name: (name ?? "").trim() || s })
    .select("id")
    .single();
  if (created?.id) return created.id;
  // Lost a race (unique violation) or insert failed — re-read before giving up.
  if (error) {
    const { data: again } = await admin.from("brands").select("id").eq("slug", s).maybeSingle();
    return again?.id ?? null;
  }
  return null;
}

// Resolve a category slug to its id, creating the category if it doesn't exist
// yet (admin "Add new category" path — e.g. the homepage category strip
// editor). Service-role insert — callers MUST already be behind requireAdmin().
// `name` is the display label for a new category; falls back to the slug.
export async function resolveOrCreateCategory(
  slug: string | null | undefined,
  name: string | null | undefined
): Promise<{ id: string; slug: string; name: string } | null> {
  const s = (slug ?? "").trim();
  if (!s) return null;
  const admin = supabaseAdmin();
  const { data: found } = await admin.from("categories").select("id, slug, name").eq("slug", s).maybeSingle();
  if (found) return found;
  const label = (name ?? "").trim() || s;
  const { data: created, error } = await admin
    .from("categories")
    .insert({ slug: s, name: label })
    .select("id, slug, name")
    .single();
  if (created) return created;
  // Lost a race (unique violation) or insert failed — re-read before giving up.
  if (error) {
    const { data: again } = await admin.from("categories").select("id, slug, name").eq("slug", s).maybeSingle();
    return again ?? null;
  }
  return null;
}

export type ProductVariantInput = {
  attributes: Record<string, string>;
  sku?: string | null;
  price?: number | null;
  mrp?: number | null;
  stock: number;
  images: string[];
};

function variantKeyOf(attributes: Record<string, string>): string {
  return Object.entries(attributes)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}:${v}`)
    .join("|");
}

// Replace a product's entire variant set. Always delete-then-insert rather
// than diffing — simpler, and both create and resubmit already reset the
// whole listing to pending review, so there's no "live" variant state to
// preserve across a save. Variant stock inserts go through
// product_variants' own triggers (migration 046), which log to
// stock_ledger and roll products.stock up to the sum automatically — this
// function does not touch products.stock itself.
export async function saveProductVariants(productId: string, variants: ProductVariantInput[] | null | undefined): Promise<void> {
  const admin = supabaseAdmin();
  await admin.from("product_variants").delete().eq("product_id", productId);
  if (!variants || variants.length === 0) return;
  const rows = variants.map(v => ({
    product_id: productId,
    attributes: v.attributes,
    variant_key: variantKeyOf(v.attributes),
    sku: v.sku || null,
    price: v.price ?? null,
    mrp: v.mrp ?? null,
    stock: v.stock,
    images: v.images
  }));
  const { error } = await admin.from("product_variants").insert(rows);
  if (error) throw error;
}

/**
 * A product's variants in the shape the product form edits them.
 *
 * Every edit path (`saveProductVariants` above) replaces the whole variant set
 * with whatever the form submits, so an edit form that doesn't load these
 * DELETES them on save — which for an apparel listing means losing every size
 * the seller entered. The three edit pages all read this and hand it to
 * ProductForm as `existing.variants`.
 */
export async function getProductVariantDrafts(productId: string): Promise<ProductVariantInput[]> {
  const { data } = await supabaseAdmin()
    .from("product_variants")
    .select("attributes, sku, price, mrp, stock, images")
    .eq("product_id", productId)
    .order("created_at", { ascending: true });
  return ((data ?? []) as ProductVariantInput[]).map(v => ({
    attributes: v.attributes ?? {},
    sku: v.sku ?? null,
    price: v.price ?? null,
    mrp: v.mrp ?? null,
    stock: v.stock ?? 0,
    images: v.images ?? []
  }));
}

// Composite product code (Seller Code + Category Tag + a sequence number,
// e.g. 'TK001-GPU-001') for the Product master sheet. Assigned once at
// creation time and never regenerated on edit — like a SKU, it's meant to
// stay stable even if the product's category changes later. Returns null
// until BOTH the seller has a seller_code (assigned at approval, migration
// 036) and the category has a category_tag (admin-assigned, not every
// category has one) — a product created before either exists just has no
// code yet, same as the master sheet already handles missing tags.
export async function generateProductCode(sellerId: string, categoryId: string | null): Promise<string | null> {
  if (!categoryId) return null;
  const admin = supabaseAdmin();
  const [{ data: seller }, { data: category }] = await Promise.all([
    admin.from("sellers").select("seller_code").eq("user_id", sellerId).maybeSingle(),
    admin.from("categories").select("category_tag").eq("id", categoryId).maybeSingle()
  ]);
  const sellerCode = seller?.seller_code;
  const categoryTag = category?.category_tag;
  if (!sellerCode || !categoryTag) return null;

  const prefix = `${sellerCode}-${categoryTag}-`;
  const { data: existing } = await admin.from("products").select("product_code").like("product_code", `${prefix}%`);
  const pattern = new RegExp(`^${prefix}(\\d+)$`);
  const max = (existing ?? []).reduce((m, r) => {
    const match = pattern.exec(r.product_code ?? "");
    return match ? Math.max(m, parseInt(match[1], 10)) : m;
  }, 0);
  return `${prefix}${String(max + 1).padStart(3, "0")}`;
}

// Brand + category options for product/catalog form dropdowns. Read fresh (not
// cached) so a just-added brand or category shows up immediately.
//
// Categories carry `parent_slug` (resolved from parent_id) so the product forms
// can rebuild the real admin-managed category tree — see
// features/categories/select-tree.ts.
export async function getBrandAndCategoryOptions(): Promise<{
  brands: { slug: string; name: string }[];
  categories: { slug: string; name: string; parent_slug: string | null }[];
}> {
  const admin = supabaseAdmin();
  const [brands, categories] = await Promise.all([
    admin.from("brands").select("slug, name").order("name"),
    admin.from("categories").select("id, slug, name, parent_id").order("name")
  ]);
  const rows = (categories.data ?? []) as { id: string; slug: string; name: string; parent_id: string | null }[];
  const slugById = new Map(rows.map(r => [r.id, r.slug]));
  return {
    brands: (brands.data ?? []) as { slug: string; name: string }[],
    categories: rows.map(r => ({
      slug: r.slug,
      name: r.name,
      parent_slug: r.parent_id ? slugById.get(r.parent_id) ?? null : null
    }))
  };
}
