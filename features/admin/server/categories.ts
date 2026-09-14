import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { writeAuditLog } from "@/features/admin/audit";

// ----------- Category management --------------------------------------------
// The real product-taxonomy `categories` table (parent_id/image_url added in
// migration 048) — distinct from the CMS taxonomy JSON that only drives the
// /categories mobile browse page's tiles (features/categories/taxonomy.ts).
// A category created or edited here is the same row products.category_id,
// category_attributes, and the commission column all key off, so a new
// (sub-)category shows up in the commission list for free — it's the same
// list, not a separate sync step.

export type CategoryRow = {
  id: string;
  slug: string;
  name: string;
  category_tag: string | null;
  commission_pct: number;
  parent_id: string | null;
  image_url: string | null;
  product_count: number;
};

function slugify(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export async function listCategoriesWithStats(): Promise<CategoryRow[]> {
  const sb = await supabaseServer();
  const [{ data: categories, error }, { data: products, error: prodError }] = await Promise.all([
    sb
      .from("categories")
      .select("id, slug, name, category_tag, commission_pct, parent_id, image_url")
      .order("name", { ascending: true }),
    sb.from("products").select("category_id")
  ]);
  if (error) throw error;
  if (prodError) throw prodError;

  const counts = new Map<string, number>();
  for (const p of products ?? []) {
    if (!p.category_id) continue;
    counts.set(p.category_id, (counts.get(p.category_id) ?? 0) + 1);
  }

  return (categories ?? []).map(c => ({
    ...c,
    product_count: counts.get(c.id) ?? 0
  })) as CategoryRow[];
}

export async function createCategory(
  actorUserId: string,
  input: { name: string; parent_id: string | null; image_url: string | null }
): Promise<{ ok: true; category: { id: string; slug: string; name: string } } | { ok: false; reason: string }> {
  const name = input.name.trim();
  if (name.length < 2) return { ok: false, reason: "Enter a category name." };
  const slug = slugify(name);
  if (!slug) return { ok: false, reason: "Enter a valid category name." };

  const sb = await supabaseServer();

  if (input.parent_id) {
    const { data: parent } = await sb.from("categories").select("id, parent_id").eq("id", input.parent_id).maybeSingle();
    if (!parent) return { ok: false, reason: "Parent category not found." };
    if (parent.parent_id) return { ok: false, reason: "Sub-categories can't have their own sub-categories." };
  }

  const { data: existing } = await sb.from("categories").select("id").eq("slug", slug).maybeSingle();
  if (existing) return { ok: false, reason: "A category with that name already exists." };

  const { data: created, error } = await sb
    .from("categories")
    .insert({ slug, name, parent_id: input.parent_id, image_url: input.image_url || null })
    .select("id, slug, name")
    .single();
  if (error || !created) return { ok: false, reason: error?.message ?? "insert_failed" };

  await writeAuditLog({
    actor_user_id: actorUserId,
    entity_type: "category",
    entity_id: created.id,
    action: "category_create",
    payload: { name, parent_id: input.parent_id }
  });
  return { ok: true, category: created };
}

export async function updateCategory(
  actorUserId: string,
  id: string,
  input: { name?: string; image_url?: string | null; parent_id?: string | null }
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const sb = await supabaseServer();
  const update: Record<string, unknown> = {};
  if (typeof input.name === "string") {
    const name = input.name.trim();
    if (name.length < 2) return { ok: false, reason: "Enter a category name." };
    update.name = name;
  }
  if (input.image_url !== undefined) update.image_url = input.image_url || null;

  // Re-parenting. Same one-level-deep rule createCategory enforces: a category
  // that has sub-categories of its own can't become someone else's sub, and
  // nothing can be filed under a row that is itself a sub. A null parent_id
  // promotes the category back to top level.
  if (input.parent_id !== undefined) {
    const parentId = input.parent_id || null;
    if (parentId === id) return { ok: false, reason: "A category can't be its own parent." };
    if (parentId) {
      const [{ data: parent }, { count: childCount }] = await Promise.all([
        sb.from("categories").select("id, parent_id").eq("id", parentId).maybeSingle(),
        sb.from("categories").select("id", { count: "exact", head: true }).eq("parent_id", id)
      ]);
      if (!parent) return { ok: false, reason: "Parent category not found." };
      if (parent.parent_id) return { ok: false, reason: "Sub-categories can't have their own sub-categories." };
      if ((childCount ?? 0) > 0) return { ok: false, reason: "Move or delete its sub-categories first." };
    }
    update.parent_id = parentId;
  }

  if (Object.keys(update).length === 0) return { ok: true };

  const { error } = await sb.from("categories").update(update).eq("id", id);
  if (error) return { ok: false, reason: error.message };

  await writeAuditLog({
    actor_user_id: actorUserId,
    entity_type: "category",
    entity_id: id,
    action: "category_update",
    payload: update
  });
  return { ok: true };
}

export async function deleteCategory(
  actorUserId: string,
  id: string
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const sb = await supabaseServer();
  const [{ count: childCount }, { count: productCount }, { data: category }] = await Promise.all([
    sb.from("categories").select("id", { count: "exact", head: true }).eq("parent_id", id),
    sb.from("products").select("id", { count: "exact", head: true }).eq("category_id", id),
    sb.from("categories").select("name").eq("id", id).maybeSingle()
  ]);
  if (!category) return { ok: false, reason: "Category not found." };
  if ((childCount ?? 0) > 0) return { ok: false, reason: "Delete or move its sub-categories first." };
  if ((productCount ?? 0) > 0) return { ok: false, reason: "Move or delete its products first." };

  const { error } = await sb.from("categories").delete().eq("id", id);
  if (error) return { ok: false, reason: error.message };

  await writeAuditLog({
    actor_user_id: actorUserId,
    entity_type: "category",
    entity_id: id,
    action: "category_delete",
    payload: { name: category.name }
  });
  return { ok: true };
}

export type CategoryDetail = {
  id: string;
  name: string;
  slug: string;
  image_url: string | null;
  commission_pct: number;
  parent: { id: string; name: string } | null;
};

export async function getCategoryDetail(id: string): Promise<CategoryDetail | null> {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("categories")
    .select("id, name, slug, image_url, commission_pct, parent:categories!categories_parent_id_fkey(id, name)")
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  const parent = Array.isArray(data.parent) ? data.parent[0] ?? null : data.parent;
  return {
    id: data.id,
    name: data.name,
    slug: data.slug,
    image_url: data.image_url,
    commission_pct: data.commission_pct,
    parent: parent ? { id: parent.id, name: parent.name } : null
  };
}

export type CategoryProductRow = {
  id: string;
  name: string;
  slug: string;
  images: string[];
  price: number;
  stock: number;
  approval_status: "pending" | "approved" | "rejected";
  visible: boolean;
};

export async function getCategoryProducts(id: string): Promise<CategoryProductRow[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("products")
    .select("id, name, slug, images, price, stock, approval_status, visible")
    .eq("category_id", id)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as CategoryProductRow[];
}
