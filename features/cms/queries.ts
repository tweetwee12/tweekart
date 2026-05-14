import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import type { CmsSection } from "./types";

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
