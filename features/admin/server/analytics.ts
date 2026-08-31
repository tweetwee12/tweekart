import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthEmailMap } from "./_auth-users";

// ----------- Traffic analytics ------------------------------------------

const EVENT_TYPES = ["page_view", "product_view", "checkout", "order_success"] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export type TrafficCounts = Record<EventType, number>;
export { EVENT_TYPES };

export type TrafficAnalytics = {
  today: TrafficCounts;
  week: TrafficCounts;
  month: TrafficCounts;
  topProducts: { path: string; views: number }[];
};

// Counts per event type over today / last 7 days / last 30 days, plus the
// most-viewed product pages in the last 7 days. Admin-only (the layout guards).
export async function getTrafficAnalytics(): Promise<TrafficAnalytics> {
  // Reads analytics_events under RLS: migration 027 adds a SELECT policy that
  // only admits active admins. (Writes go through /api/track on the service
  // role.)
  const sb = await supabaseServer();
  const now = new Date();
  const startToday = new Date(now);
  startToday.setHours(0, 0, 0, 0);
  const start7 = new Date(now);
  start7.setDate(now.getDate() - 7);
  const start30 = new Date(now);
  start30.setDate(now.getDate() - 30);

  const windows: [keyof Omit<TrafficAnalytics, "topProducts">, Date][] = [
    ["today", startToday],
    ["week", start7],
    ["month", start30]
  ];

  const countOf = (type: EventType, since: Date) =>
    sb
      .from("analytics_events")
      .select("id", { count: "exact", head: true })
      .eq("event_type", type)
      .gte("created_at", since.toISOString());

  const results = await Promise.all(
    windows.flatMap(([, since]) => EVENT_TYPES.map(t => countOf(t, since)))
  );

  const out = {} as Pick<TrafficAnalytics, "today" | "week" | "month">;
  let i = 0;
  for (const [key] of windows) {
    const counts = {} as TrafficCounts;
    for (const t of EVENT_TYPES) counts[t] = results[i++].count ?? 0;
    out[key] = counts;
  }

  const top = await sb.rpc("analytics_top_paths", {
    p_event_type: "product_view",
    p_since: start7.toISOString(),
    p_limit: 10
  });

  const topProducts = (top.data ?? []).map((r: { path: string; views: number | string }) => ({
    path: r.path,
    views: Number(r.views)
  }));

  return { ...out, topProducts };
}

// ----------- Raw behavior log --------------------------------------------

export type AdminBehaviorEvent = {
  id: number;
  created_at: string;
  event_type: EventType;
  path: string;
  user_id: string | null;
  user_email: string | null; // null when user_id is null (guest) OR the auth-users cache missed
};

// Most-recent tracked events, one row per event — the raw counterpart to the
// aggregated counts above. Emails come from the same cached auth.users
// snapshot the Users/Returns/Audit admin pages already share.
export async function listBehaviorEvents(opts: {
  eventType?: EventType | "all";
  limit?: number;
} = {}): Promise<AdminBehaviorEvent[]> {
  const sb = await supabaseServer();
  let q = sb
    .from("analytics_events")
    .select("id, event_type, path, user_id, created_at")
    .order("created_at", { ascending: false })
    .limit(Math.min(opts.limit ?? 200, 500));
  if (opts.eventType && opts.eventType !== "all") q = q.eq("event_type", opts.eventType);
  const { data, error } = await q;
  if (error) throw error;

  const rows = (data ?? []) as Array<{
    id: number;
    event_type: EventType;
    path: string;
    user_id: string | null;
    created_at: string;
  }>;
  const emailById = await getAuthEmailMap();

  return rows.map(r => ({
    id: r.id,
    created_at: r.created_at,
    event_type: r.event_type,
    path: r.path,
    user_id: r.user_id,
    user_email: r.user_id ? emailById.get(r.user_id) ?? null : null
  }));
}
