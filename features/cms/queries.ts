import "server-only";
import { unstable_cache } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import type { CmsSection, FooterPayload } from "./types";
import { DEFAULT_FOOTER } from "@/components/Footer.defaults";

// CMS content is public and changes rarely, so it's cached across requests
// (revalidates every 60s). This keeps storefront pages off a per-request DB
// round-trip even while they render dynamically. Uses the cookieless anon
// client because unstable_cache forbids cookies().
export const getHomeSections = unstable_cache(
  async (): Promise<CmsSection[]> => {
    const sb = supabasePublic();
    const { data, error } = await sb
      .from("cms_sections")
      .select("id, position, kind, payload")
      .eq("surface", "home")
      .eq("active", true)
      .order("position", { ascending: true });

    if (error) throw error;
    return (data ?? []) as unknown as CmsSection[];
  },
  ["cms-home-sections"],
  { revalidate: 60, tags: ["cms:home"] }
);

// Returns the single footer payload from cms_sections (surface='footer').
// Falls back to DEFAULT_FOOTER if the row is missing so the rendered footer
// never blanks out due to a missing seed or transient DB miss.
export const getFooter = unstable_cache(
  async (): Promise<FooterPayload> => {
    const sb = supabasePublic();
    const { data } = await sb
      .from("cms_sections")
      .select("payload")
      .eq("surface", "footer")
      .eq("kind", "footer")
      .maybeSingle();
    return ((data as { payload?: FooterPayload } | null)?.payload) ?? DEFAULT_FOOTER;
  },
  ["cms-footer"],
  { revalidate: 60, tags: ["cms:footer"] }
);
