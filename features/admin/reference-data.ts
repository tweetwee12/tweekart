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
// cached) so a just-added brand shows up immediately.
export async function getBrandAndCategoryOptions(): Promise<{
  brands: { slug: string; name: string }[];
  categories: { slug: string; name: string }[];
}> {
  const admin = supabaseAdmin();
  const [brands, categories] = await Promise.all([
    admin.from("brands").select("slug, name").order("name"),
    admin.from("categories").select("slug, name").order("name")
  ]);
  return {
    brands: (brands.data ?? []) as { slug: string; name: string }[],
    categories: (categories.data ?? []) as { slug: string; name: string }[]
  };
}
