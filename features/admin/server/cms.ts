import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

// ----------- CMS ---------------------------------------------------------

export async function listAllCmsSections(surface: string) {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("cms_sections")
    .select("id, surface, slot, kind, position, active, payload, updated_at")
    .eq("surface", surface)
    .order("position", { ascending: true });
  return data ?? [];
}

export async function listBanners() {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("banners")
    .select("*")
    .order("placement", { ascending: true })
    .order("position", { ascending: true });
  return data ?? [];
}
