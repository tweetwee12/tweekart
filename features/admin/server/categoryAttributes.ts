import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

// ----------- Category variant attributes -----------------------------------
// Admin-configurable per category, e.g. Garments -> Color (Red, Blue, ...),
// Size (S, M, L, ...). `values` is a curated list, not free text, so a
// seller picks from it when building a product's variants (migration 046).
// This is the data source for the "Variant attributes" section on
// /admin/categories, the only place these are editable.

export type CategoryAttributeRow = {
  id: string;
  category_id: string;
  category_name: string;
  category_slug: string;
  name: string;
  values: string[];
  position: number;
};

export async function listCategoryAttributes(): Promise<CategoryAttributeRow[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("category_attributes")
    .select("id, category_id, name, values, position, category:categories(name, slug)")
    .order("position", { ascending: true });
  if (error) throw error;

  type Row = {
    id: string;
    category_id: string;
    name: string;
    values: string[];
    position: number;
    category: { name: string; slug: string } | { name: string; slug: string }[] | null;
  };
  return ((data ?? []) as unknown as Row[]).map(r => {
    const c = Array.isArray(r.category) ? r.category[0] ?? null : r.category;
    return {
      id: r.id,
      category_id: r.category_id,
      category_name: c?.name ?? "—",
      category_slug: c?.slug ?? "",
      name: r.name,
      values: r.values ?? [],
      position: r.position
    };
  });
}

// Attribute name + allowed values for one category — what the seller
// product form actually needs when building a variant picker.
export async function getCategoryAttributes(categoryId: string): Promise<Array<{ name: string; values: string[] }>> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("category_attributes")
    .select("name, values")
    .eq("category_id", categoryId)
    .order("position", { ascending: true });
  if (error) throw error;
  return (data ?? []) as Array<{ name: string; values: string[] }>;
}

// Same, keyed by the (sub-)category slug the ProductForm actually has —
// used by /api/categories/[slug]/attributes.
export async function getCategoryAttributesBySlug(slug: string): Promise<Array<{ name: string; values: string[] }>> {
  const sb = await supabaseServer();
  const { data: category } = await sb.from("categories").select("id").eq("slug", slug).maybeSingle();
  if (!category) return [];
  return getCategoryAttributes(category.id);
}

export async function upsertCategoryAttribute(input: {
  category_id: string;
  name: string;
  values: string[];
}): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  const category_id = input.category_id.trim();
  const name = input.name.trim();
  if (!category_id) return { ok: false, reason: "Category is required" };
  if (!name) return { ok: false, reason: "Attribute name is required" };
  const values = Array.from(new Set(input.values.map(v => v.trim()).filter(Boolean)));
  if (values.length === 0) return { ok: false, reason: "Add at least one value" };

  const sb = await supabaseServer();
  const { data: existing } = await sb
    .from("category_attributes")
    .select("id, position")
    .eq("category_id", category_id)
    .eq("name", name)
    .maybeSingle();

  if (existing) {
    const { error } = await sb.from("category_attributes").update({ values }).eq("id", existing.id);
    if (error) return { ok: false, reason: error.message };
    return { ok: true, id: existing.id };
  }

  const { count } = await sb
    .from("category_attributes")
    .select("id", { count: "exact", head: true })
    .eq("category_id", category_id);
  const { data: created, error } = await sb
    .from("category_attributes")
    .insert({ category_id, name, values, position: count ?? 0 })
    .select("id")
    .single();
  if (error || !created) return { ok: false, reason: error?.message ?? "insert_failed" };
  return { ok: true, id: created.id };
}

export async function deleteCategoryAttribute(id: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const sb = await supabaseServer();
  const { error } = await sb.from("category_attributes").delete().eq("id", id);
  if (error) return { ok: false, reason: error.message };
  return { ok: true };
}
