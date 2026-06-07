import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { type CatalogProductDraft } from "./catalog-types";

// Re-export so existing server importers keep working unchanged.
export { validateCatalogProductDraft } from "./catalog-types";
export type { CatalogProductDraft, ValidatedCatalogDraft } from "./catalog-types";

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 80);
}

// Resolve an optional reference slug to its id (category or brand). Returns null
// when the slug is empty or unknown (brand is optional; an unknown category id
// becomes null — the form validates the slug is non-empty, not that it exists).
async function resolveRefId(
  sb: Awaited<ReturnType<typeof supabaseServer>>,
  table: "categories" | "brands",
  slug: string | null | undefined
): Promise<string | null> {
  const s = (slug ?? "").trim();
  if (!s) return null;
  const { data } = await sb.from(table).select("id").eq("slug", s).maybeSingle();
  return data?.id ?? null;
}

// Resolve a brand slug to its id, creating the brand row if it doesn't exist yet
// (the form's "Add new brand" path). Uses the service-role client so the insert
// isn't blocked by RLS — callers must already be behind requireAdmin(). `name`
// is the display label for a freshly created brand; falls back to the slug.
async function resolveOrCreateBrand(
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

// Brand + category options for the catalog product form dropdowns. Read fresh
// (not cached) so a just-added brand shows up immediately.
export async function getCatalogFormOptions(): Promise<{
  brands: { slug: string; name: string }[];
  categories: { slug: string; name: string }[];
}> {
  const sb = await supabaseServer();
  const [brands, categories] = await Promise.all([
    sb.from("brands").select("slug, name").order("name"),
    sb.from("categories").select("slug, name").order("name")
  ]);
  return {
    brands: (brands.data ?? []) as { slug: string; name: string }[],
    categories: (categories.data ?? []) as { slug: string; name: string }[]
  };
}

// List for the admin management page. brand/category FKs ARE declared on
// catalog_products (unlike products.seller_id), so PostgREST embedding works.
export async function listAdminCatalogProducts(
  filter: "all" | "active" | "inactive" | "pending" = "all"
) {
  const sb = await supabaseServer();
  let q = sb
    .from("catalog_products")
    .select(`
      id, slug, name, condition, hsn_code, images, approval_status, active, created_at,
      brand:brands(name), category:categories(name)
    `)
    .order("created_at", { ascending: false })
    .limit(200);
  if (filter === "active") q = q.eq("active", true).eq("approval_status", "approved");
  else if (filter === "inactive") q = q.eq("active", false);
  else if (filter === "pending") q = q.eq("approval_status", "pending");
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as unknown as Array<{
    id: string; slug: string; name: string; condition: "new" | "refurbished";
    hsn_code: string | null; images: string[]; approval_status: string; active: boolean;
    created_at: string; brand: { name: string } | null; category: { name: string } | null;
  }>;
}

// Single row mapped into the form's draft shape (slugs, not ids) for prefill.
export async function getAdminCatalogProduct(id: string): Promise<
  (CatalogProductDraft & { id: string; slug: string; approval_status: string; active: boolean }) | null
> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("catalog_products")
    .select(`
      id, slug, name, description, condition, processor, hsn_code, images, specs,
      approval_status, active, brand:brands(slug), category:categories(slug)
    `)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const r = data as unknown as {
    id: string; slug: string; name: string; description: string | null;
    condition: "new" | "refurbished"; processor: string | null; hsn_code: string | null;
    images: string[] | null; specs: Record<string, string> | null;
    approval_status: string; active: boolean;
    brand: { slug: string } | null; category: { slug: string } | null;
  };
  return {
    id: r.id,
    slug: r.slug,
    approval_status: r.approval_status,
    active: r.active,
    name: r.name,
    description: r.description ?? "",
    category_slug: r.category?.slug ?? "",
    brand_slug: r.brand?.slug ?? null,
    condition: r.condition,
    processor: r.processor ?? null,
    hsn_code: r.hsn_code ?? null,
    images: r.images ?? [],
    specs: r.specs ?? {}
  };
}

// Create an admin-owned catalog product: approved + active immediately, so
// sellers can attach offers right away. proposed_by_seller_id stays null.
export async function createCatalogProduct(draft: CatalogProductDraft): Promise<{ id: string }> {
  const sb = await supabaseServer();
  const [category_id, brand_id] = await Promise.all([
    resolveRefId(sb, "categories", draft.category_slug),
    resolveOrCreateBrand(draft.brand_slug, draft.brand_name)
  ]);
  const slug = `${slugify(draft.name)}-${Math.random().toString(36).slice(2, 8)}`;
  const { data, error } = await sb
    .from("catalog_products")
    .insert({
      slug,
      name: draft.name,
      description: draft.description,
      condition: draft.condition,
      images: draft.images,
      specs: draft.specs,
      processor: draft.processor,
      brand_id,
      category_id,
      hsn_code: draft.hsn_code,
      approval_status: "approved",
      active: true
    })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("insert_failed");
  return { id: data.id };
}

// Edit the descriptive fields. Does NOT touch approval_status/active (use
// setCatalogProductActive for retire/restore). HSN is admin-owned and editable here.
export async function updateCatalogProduct(id: string, draft: CatalogProductDraft): Promise<void> {
  const sb = await supabaseServer();
  const [category_id, brand_id] = await Promise.all([
    resolveRefId(sb, "categories", draft.category_slug),
    resolveOrCreateBrand(draft.brand_slug, draft.brand_name)
  ]);
  const { error } = await sb
    .from("catalog_products")
    .update({
      name: draft.name,
      description: draft.description,
      condition: draft.condition,
      images: draft.images,
      specs: draft.specs,
      processor: draft.processor,
      brand_id,
      category_id,
      hsn_code: draft.hsn_code
    })
    .eq("id", id);
  if (error) throw error;
}

// Retire (active=false) hides the product from the storefront AND makes its
// offers unsellable at checkout (place_*_v2 gate on cp.active). Restore = true.
export async function setCatalogProductActive(id: string, active: boolean): Promise<void> {
  const sb = await supabaseServer();
  const { error } = await sb.from("catalog_products").update({ active }).eq("id", id);
  if (error) throw error;
}
