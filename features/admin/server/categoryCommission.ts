import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

// ----------- Category commissions ------------------------------------------
// Commission is set per category, not per seller (migration 044) — every
// product's platform cut is whatever its category charges, regardless of
// which seller listed it. This is the data source for the Category
// commissions dashboard (/admin/categories), the only place these rates are
// editable.

export type CategoryCommissionRow = {
  id: string;
  slug: string;
  name: string;
  category_tag: string | null;
  commission_pct: number;
};

export async function listCategoryCommissions(): Promise<CategoryCommissionRow[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("categories")
    .select("id, slug, name, category_tag, commission_pct")
    .order("name", { ascending: true });
  if (error) throw error;
  return (data ?? []) as CategoryCommissionRow[];
}
