import "server-only";
import { unstable_cache } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import type { CmsSection, FooterPayload, HomeModePayload } from "./types";
import { HOME_MODE_KIND, HOME_MODE_DEFAULT, isKeptKind, normalizeHomeMode } from "./home-mode";
import { DEFAULT_FOOTER } from "@/components/Footer.defaults";

type HomeRow = { id: string; position: number; kind: string; payload: unknown };

/**
 * The homepage as configured: the "show all products" switch plus the sections
 * to render under it.
 *
 * CMS content is public and changes rarely, so it's cached across requests
 * (revalidates every 60s). This keeps storefront pages off a per-request DB
 * round-trip even while they render dynamically. Uses the cookieless anon
 * client because unstable_cache forbids cookies().
 *
 * Two things happen in here rather than in the renderer, so that every client —
 * web and the /api/cms/home JSON the Android app reads — sees the same page:
 *   - the `home_mode` config row is stripped out (it isn't a section), and
 *   - when the switch is on, only the kept kinds survive (banners + the
 *     category tiles). The rest stay in the DB untouched; see
 *     features/cms/home-mode.ts.
 *
 * Both happen *inside* the cached function, not after it, so the rows that
 * won't render never exist outside this boundary — otherwise React serialises
 * the whole section set (every hidden banner URL and rail config) into the
 * page's flight payload for no one to read.
 */
export const getHomePage = unstable_cache(
  async (): Promise<{ mode: HomeModePayload; sections: CmsSection[] }> => {
    const sb = supabasePublic();
    const { data, error } = await sb
      .from("cms_sections")
      .select("id, position, kind, payload")
      .eq("surface", "home")
      .eq("active", true)
      .order("position", { ascending: true });

    if (error) throw error;
    const rows = (data ?? []) as unknown as HomeRow[];

    const modeRow = rows.find(r => r.kind === HOME_MODE_KIND);
    // No row yet (the seed in migration 071 hasn't been applied) = switch off,
    // i.e. the curated homepage this code has always rendered.
    const mode = modeRow ? normalizeHomeMode(modeRow.payload) : HOME_MODE_DEFAULT;
    const renderable = rows.filter(r => r.kind !== HOME_MODE_KIND);
    const sections = (mode.enabled
      ? renderable.filter(r => isKeptKind(r.kind))
      : renderable) as unknown as CmsSection[];
    return { mode, sections };
  },
  ["cms-home-sections"],
  { revalidate: 60, tags: ["cms:home"] }
);

export async function getHomeSections(): Promise<CmsSection[]> {
  return (await getHomePage()).sections;
}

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
