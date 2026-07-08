import "server-only";
import { unstable_cache } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import {
  CATEGORY_SURFACE,
  CATEGORY_TAXONOMY_KIND,
  DEFAULT_TAXONOMY,
  type MainCategory
} from "./taxonomy";

// Storefront read of the category taxonomy. Cookieless + cached so /categories
// stays static / ISR. Falls back to DEFAULT_TAXONOMY until an admin saves one.
export const getCategoryTaxonomy = unstable_cache(
  async (): Promise<MainCategory[]> => {
    const sb = supabasePublic();
    const { data } = await sb
      .from("cms_sections")
      .select("payload")
      .eq("surface", CATEGORY_SURFACE)
      .eq("kind", CATEGORY_TAXONOMY_KIND)
      .eq("active", true)
      .order("position", { ascending: true })
      .limit(1)
      .maybeSingle();
    const row = data as { payload?: { mains?: MainCategory[] } } | null;
    const mains = row?.payload?.mains;
    return mains && mains.length > 0 ? mains : DEFAULT_TAXONOMY;
  },
  ["category-taxonomy"],
  { revalidate: 300, tags: ["cms:categories"] }
);
