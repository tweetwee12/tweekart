import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

// Curated fallback so the "Trending" row is always useful, even before enough
// real searches have accrued. All map to terms that return catalog results.
export const DEFAULT_TRENDING = [
  "Monitor",
  "Keyboard & mouse",
  "Graphics card",
  "Printer",
  "Headphones",
  "Gaming cabinet",
  "Wireless mouse",
  "HP"
];

// Top real search terms (last 30 days), padded with curated defaults so the
// list is always populated. Real terms lead as data accrues.
export async function getTrendingTerms(): Promise<string[]> {
  try {
    const { data } = await supabaseAdmin().rpc("trending_search_terms", { days: 30, lim: 8 });
    const real = ((data ?? []) as { term: string; hits: number }[]).map(r => r.term).filter(Boolean);
    const seen = new Set(real.map(t => t.toLowerCase()));
    const out = [...real];
    for (const d of DEFAULT_TRENDING) {
      if (out.length >= 8) break;
      if (!seen.has(d.toLowerCase())) {
        out.push(d);
        seen.add(d.toLowerCase());
      }
    }
    return out.slice(0, 8);
  } catch {
    return DEFAULT_TRENDING;
  }
}

// Fire-and-forget: record an executed search so it can trend. Analytics-style —
// never throws.
export async function logSearchTerm(termRaw: string, sessionId: string | null): Promise<void> {
  const term = termRaw.trim().replace(/\s+/g, " ").slice(0, 80);
  if (term.length < 2) return;
  try {
    await supabaseAdmin()
      .from("search_events")
      .insert({ term, session_id: sessionId ? sessionId.slice(0, 64) : null });
  } catch {
    // ignore — logging must never break search
  }
}
