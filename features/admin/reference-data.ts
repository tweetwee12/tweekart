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
