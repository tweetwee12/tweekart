import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

export type GstRateReferenceRow = {
  hsn_chapter: string;
  label: string;
  rate_pct: number;
  updated_at: string;
};

export async function listGstRateReference(): Promise<GstRateReferenceRow[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("gst_rate_reference")
    .select("hsn_chapter, label, rate_pct, updated_at")
    .order("hsn_chapter", { ascending: true });
  if (error) throw error;
  return (data ?? []).map(r => ({ ...r, rate_pct: Number(r.rate_pct) })) as GstRateReferenceRow[];
}

export async function upsertGstRateReference(
  adminUserId: string,
  input: { hsn_chapter: string; label: string; rate_pct: number }
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const hsn_chapter = input.hsn_chapter.trim();
  if (!/^\d{2}$/.test(hsn_chapter)) return { ok: false, reason: "HSN chapter must be exactly 2 digits" };
  const label = input.label.trim();
  if (!label) return { ok: false, reason: "Label is required" };
  if (label.length > 200) return { ok: false, reason: "Label must be 200 characters or fewer" };
  const rate_pct = Number(input.rate_pct);
  if (!Number.isFinite(rate_pct) || rate_pct < 0 || rate_pct > 100) return { ok: false, reason: "Rate must be between 0 and 100" };

  const sb = await supabaseServer();
  const { error } = await sb
    .from("gst_rate_reference")
    .upsert({ hsn_chapter, label, rate_pct, updated_at: new Date().toISOString(), updated_by: adminUserId });
  if (error) return { ok: false, reason: error.message };
  return { ok: true };
}

export async function deleteGstRateReference(hsnChapter: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const sb = await supabaseServer();
  const { error } = await sb.from("gst_rate_reference").delete().eq("hsn_chapter", hsnChapter.trim());
  if (error) return { ok: false, reason: error.message };
  return { ok: true };
}
