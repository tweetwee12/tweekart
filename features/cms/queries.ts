import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import type { CmsSection, FooterPayload } from "./types";
import { DEFAULT_FOOTER } from "@/components/Footer.defaults";

export async function getHomeSections(): Promise<CmsSection[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("cms_sections")
    .select("id, position, kind, payload")
    .eq("surface", "home")
    .eq("active", true)
    .order("position", { ascending: true });

  if (error) throw error;
  return (data ?? []) as unknown as CmsSection[];
}

// Returns the single footer payload from cms_sections (surface='footer').
// Falls back to DEFAULT_FOOTER if the row is missing so the rendered footer
// never blanks out due to a missing seed or transient DB miss.
export async function getFooter(): Promise<FooterPayload> {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("cms_sections")
    .select("payload")
    .eq("surface", "footer")
    .eq("kind", "footer")
    .maybeSingle();
  return (data?.payload as FooterPayload | undefined) ?? DEFAULT_FOOTER;
}
