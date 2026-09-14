import "server-only";
import { unstable_cache } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import { DEFAULT_TAXONOMY, type MainCategory, type SubCategory } from "./taxonomy";

type Row = {
  id: string;
  slug: string;
  name: string;
  icon: string | null;
  image_url: string | null;
  parent_id: string | null;
};

// The `categories` table IS the taxonomy (migration 055): a top-level row is a
// main category, its children are the sub-category tiles. Admin Category
// Management writes that table, so a sub-category filed under a main in the
// admin panel shows up here — one source of truth, no separate CMS blob to
// keep in sync.
//
// Cookieless + cached so /categories stays static / ISR. The admin category
// routes bust the "cms:categories" tag on every write, so edits appear at once
// rather than waiting out the revalidate window.
export const getCategoryTaxonomy = unstable_cache(
  async (): Promise<MainCategory[]> => {
    const sb = supabasePublic();
    const { data } = await sb
      .from("categories")
      .select("id, slug, name, icon, image_url, parent_id")
      .order("position", { ascending: true })
      .order("name", { ascending: true });

    const rows = (data ?? []) as Row[];
    if (rows.length === 0) return DEFAULT_TAXONOMY;

    // Rows arrive in (position, name) order, so pushing in sequence gives each
    // main its tiles in the order admin set.
    const subsByParent = new Map<string, SubCategory[]>();
    for (const r of rows) {
      if (!r.parent_id) continue;
      const sub: SubCategory = {
        slug: r.slug,
        name: r.name,
        icon: r.icon ?? "Package",
        image_url: r.image_url ?? undefined
      };
      subsByParent.set(r.parent_id, [...(subsByParent.get(r.parent_id) ?? []), sub]);
    }

    const mains = rows
      .filter(r => !r.parent_id)
      .map(r => ({
        slug: r.slug,
        name: r.name,
        icon: r.icon ?? "Package",
        image_url: r.image_url ?? undefined,
        subs: subsByParent.get(r.id) ?? []
      }))
      // A main with no sub-categories has no tiles to show — it would render as
      // a dead rail entry with an empty pane, so it stays off the storefront
      // until it has at least one sub-category.
      .filter(m => m.subs.length > 0);

    return mains.length > 0 ? mains : DEFAULT_TAXONOMY;
  },
  ["category-taxonomy"],
  { revalidate: 300, tags: ["cms:categories"] }
);
