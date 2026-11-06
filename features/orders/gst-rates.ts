import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { lineGstPct } from "@/lib/pricing";

/**
 * The GST rate frozen on each order line (order_items.gst_rate_pct, migration
 * 103), by line id. Lines from before it — or a database without the column —
 * come back as null, which lineGstPct() reads as the platform 18%.
 *
 * A read of its own, never folded into a bigger select: a missing column must
 * cost the GST figure its precision, not take the whole page down.
 */
export async function getLineGstRates(itemIds: string[]): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  const ids = [...new Set(itemIds.filter(Boolean))];
  for (let i = 0; i < ids.length; i += 500) {
    const { data, error } = await supabaseAdmin()
      .from("order_items")
      .select("id, gst_rate_pct")
      .in("id", ids.slice(i, i + 500));
    if (error) {
      console.error("[gst-rates] could not read line rates:", error.message);
      return out;
    }
    for (const r of (data ?? []) as { id: string; gst_rate_pct: number | string | null }[]) {
      out.set(r.id, r.gst_rate_pct === null ? null : Number(r.gst_rate_pct));
    }
  }
  return out;
}

/**
 * GST inside a parcel's GST-inclusive lines after a discount apportioned by
 * value, each line at its own rate, rounded once.
 */
export function parcelGst(
  lines: Array<{ id: string; line_total: number }>,
  rates: Map<string, number | null>,
  discount: number
): number {
  const subtotal = lines.reduce((s, l) => s + l.line_total, 0);
  const factor = subtotal > 0 ? Math.max(0, subtotal - discount) / subtotal : 1;
  const gst = lines.reduce((s, l) => {
    const rate = lineGstPct(rates.get(l.id));
    return s + (l.line_total * factor * rate) / (100 + rate);
  }, 0);
  return Math.round(gst);
}
