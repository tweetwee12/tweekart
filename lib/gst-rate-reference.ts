import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

// The "typical GST rate" badge on the HSN picker (components/HsnCodeField.tsx)
// reads from the gst_rate_reference table, not a hardcoded value — GST rate
// schedules change by government notification, so an admin edits this from
// Admin → Finance rather than needing a code deploy every time the rate
// changes. See features/admin/server/gstRates.ts for the admin CRUD.
// Purely informational either way: never read by checkout/invoice math,
// which stays on the flat GST_RATE in lib/pricing.ts.
export async function typicalGstRateForHsn(code: string): Promise<number | null> {
  const chapter = code.trim().slice(0, 2);
  if (chapter.length < 2) return null;
  const sb = await supabaseServer();
  const { data } = await sb.from("gst_rate_reference").select("rate_pct").eq("hsn_chapter", chapter).maybeSingle();
  return data ? Number(data.rate_pct) : null;
}
