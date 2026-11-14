import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import type { DashboardRange, MetricDelta, SellerDashboardMetrics } from "./types";

// Traffic + sales metrics behind the seller dashboard.
//
// Kept out of server.ts, which is already the seller domain's catch-all: this
// is the only code that reads analytics_events, and it is the only seller code
// that has to cope with a migration not being applied yet (see trafficCounts).

/**
 * Window boundaries for a dashboard range, plus the equal-length window before
 * it that every delta is measured against.
 *
 * Boundaries are half-open [from, to) on whole INDIA-time days — the server
 * runs in UTC, and local-midnight arithmetic there started "today" at 5:30 am
 * IST. India has no daylight saving, so a day is always 24 hours. `yesterday` is a
 * closed day, not a rolling 24 hours — a seller checking at 9am wants
 * yesterday's finished number, not a window that is three-quarters last night.
 * The other ranges run to the end of today so today's traffic counts as it
 * accrues.
 */
export function dashboardWindow(
  range: DashboardRange,
  now = new Date()
): { from: Date; to: Date; prevFrom: Date; prevTo: Date; bucket: "day" | "month" } {
  const startOfToday = istMidnight(now);
  const days = (d: Date, n: number) => new Date(d.getTime() + n * DAY_MS);

  if (range === "yesterday") {
    const to = startOfToday;
    const from = days(to, -1);
    const prevTo = from;
    const prevFrom = days(prevTo, -1);
    return { from, to, prevFrom, prevTo, bucket: "day" };
  }

  const to = days(startOfToday, 1);
  let from: Date;
  if (range === "7d") from = days(to, -7);
  else if (range === "30d") from = days(to, -30);
  else {
    // A year back on the India calendar.
    const ist = new Date(to.getTime() + IST_MS);
    ist.setUTCFullYear(ist.getUTCFullYear() - 1);
    from = new Date(ist.getTime() - IST_MS);
  }

  const spanMs = to.getTime() - from.getTime();
  const prevTo = new Date(from);
  const prevFrom = new Date(from.getTime() - spanMs);
  // 365 daily bars is unreadable at dashboard width, so a year charts by month.
  return { from, to, prevFrom, prevTo, bucket: range === "1y" ? "month" : "day" };
}

const IST_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

/** 00:00 India time on the India day that contains `d`. */
function istMidnight(d: Date): Date {
  const shifted = new Date(d.getTime() + IST_MS);
  shifted.setUTCHours(0, 0, 0, 0);
  return new Date(shifted.getTime() - IST_MS);
}

function delta(current: number, previous: number): MetricDelta {
  // No percentage when the previous period was zero: "+∞%" is not a number a
  // seller can act on, and the UI says "New" instead.
  const change_pct = previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;
  return { current, previous, change_pct };
}

type TrafficCounts = { views: number; clicks: number; viewers: number };
type Supa = Awaited<ReturnType<typeof supabaseServer>>;

/**
 * Views/clicks for one seller in one window, via the migration-062 RPC.
 *
 * Returns null — not zeros — when the RPC is absent, so the caller can tell
 * "the migration has not been applied" apart from "nobody looked". Showing a
 * confident 0 views to a seller who actually had traffic is worse than showing
 * nothing at all.
 */
async function trafficCounts(sb: Supa, sellerId: string, from: Date, to: Date): Promise<TrafficCounts | null> {
  const { data, error } = await sb.rpc("seller_traffic_counts", {
    p_seller_id: sellerId,
    p_from: from.toISOString(),
    p_to: to.toISOString()
  });
  if (error) return null;
  const row = (Array.isArray(data) ? data[0] : data) as Partial<TrafficCounts> | undefined;
  return {
    views: Number(row?.views ?? 0),
    clicks: Number(row?.clicks ?? 0),
    viewers: Number(row?.viewers ?? 0)
  };
}

/**
 * India-calendar key for bucketing, so order buckets line up with the traffic
 * series (seller_traffic_series truncates in Asia/Kolkata since migration 116).
 */
function bucketKey(d: Date, bucket: "day" | "month"): string {
  return new Date(d.getTime() + IST_MS).toISOString().slice(0, bucket === "month" ? 7 : 10);
}

/**
 * Everything the seller dashboard counts and charts, for one range.
 *
 * Sales come straight from order_items — the same source as the growth report,
 * and never dependent on the traffic migration. Traffic comes from the
 * analytics RPCs and degrades to `traffic_unavailable` when those are missing.
 */
export async function getSellerDashboardMetrics(
  sellerId: string,
  range: DashboardRange
): Promise<SellerDashboardMetrics> {
  const sb = await supabaseServer();
  const { from, to, prevFrom, prevTo, bucket } = dashboardWindow(range);

  const [current, previous, seriesRes, topRes, salesRes] = await Promise.all([
    trafficCounts(sb, sellerId, from, to),
    trafficCounts(sb, sellerId, prevFrom, prevTo),
    sb.rpc("seller_traffic_series", {
      p_seller_id: sellerId,
      p_from: from.toISOString(),
      p_to: to.toISOString(),
      p_bucket: bucket
    }),
    sb.rpc("seller_top_viewed_products", {
      p_seller_id: sellerId,
      p_from: from.toISOString(),
      p_to: to.toISOString(),
      p_limit: 5
    }),
    // One read covering both windows, split in JS below: cheaper than two round
    // trips, and it keeps the two periods definitionally identical.
    sb
      .from("order_items")
      .select("qty, net_to_seller, order:orders!inner(id, placed_at)")
      .eq("seller_id", sellerId)
      // A cancelled parcel is not a sale (the order, or just this seller's part).
      .neq("fulfilment_status", "cancelled")
      .gte("orders.placed_at", prevFrom.toISOString())
      .lt("orders.placed_at", to.toISOString())
  ]);

  type SalesRow = {
    qty: number;
    net_to_seller: number | null;
    order: { id: string; placed_at: string } | { id: string; placed_at: string }[];
  };
  const salesRows = ((salesRes.data ?? []) as unknown as SalesRow[]).map(r => ({
    ...r,
    order: Array.isArray(r.order) ? r.order[0] : r.order
  }));

  // Orders are DISTINCT orders, not line items: a buyer taking three of this
  // seller's products in one basket is one order — one thing to pack, and the
  // unit every other number on the page is measured per.
  function salesIn(windowFrom: Date, windowTo: Date) {
    const orderIds = new Set<string>();
    let units = 0;
    let revenue = 0;
    for (const r of salesRows) {
      if (!r.order?.placed_at) continue;
      const t = new Date(r.order.placed_at).getTime();
      if (t < windowFrom.getTime() || t >= windowTo.getTime()) continue;
      orderIds.add(r.order.id);
      units += Number(r.qty) || 0;
      // net_to_seller — what the seller actually earns — and 0 when it is not
      // set, exactly as getSellerGrowthReport does. Falling back to line_total
      // would count the buyer's price, commission included, and would make this
      // page quietly disagree with Reports about the same period.
      revenue += r.net_to_seller ?? 0;
    }
    return { orders: orderIds.size, units, revenue };
  }

  const nowSales = salesIn(from, to);
  const prevSales = salesIn(prevFrom, prevTo);

  const traffic_unavailable = current === null;
  const cur = current ?? { views: 0, clicks: 0, viewers: 0 };
  const prev = previous ?? { views: 0, clicks: 0, viewers: 0 };

  type SeriesRow = { bucket: string; views: number | string; clicks: number | string };
  const series = (seriesRes.error ? [] : ((seriesRes.data ?? []) as SeriesRow[])).map(r => ({
    date: new Date(r.bucket).toISOString(),
    views: Number(r.views) || 0,
    clicks: Number(r.clicks) || 0,
    orders: 0
  }));

  // Orders per bucket, so the chart shows demand against traffic instead of
  // leaving the seller to correlate two separate graphs by eye.
  const orderIdsByBucket = new Map<string, Set<string>>();
  for (const r of salesRows) {
    if (!r.order?.placed_at) continue;
    const t = new Date(r.order.placed_at);
    if (t.getTime() < from.getTime() || t.getTime() >= to.getTime()) continue;
    const key = bucketKey(t, bucket);
    if (!orderIdsByBucket.has(key)) orderIdsByBucket.set(key, new Set());
    orderIdsByBucket.get(key)!.add(r.order.id);
  }
  for (const point of series) {
    point.orders = orderIdsByBucket.get(bucketKey(new Date(point.date), bucket))?.size ?? 0;
  }

  type TopRow = { product_id: string; name: string; slug: string; views: number | string; clicks: number | string };
  const top_products = (topRes.error ? [] : ((topRes.data ?? []) as TopRow[])).map(r => ({
    product_id: r.product_id,
    name: r.name,
    slug: r.slug,
    views: Number(r.views) || 0,
    clicks: Number(r.clicks) || 0
  }));

  return {
    range,
    from: from.toISOString(),
    to: to.toISOString(),
    bucket,
    views: delta(cur.views, prev.views),
    clicks: delta(cur.clicks, prev.clicks),
    viewers: delta(cur.viewers, prev.viewers),
    orders: delta(nowSales.orders, prevSales.orders),
    units: delta(nowSales.units, prevSales.units),
    revenue: delta(nowSales.revenue, prevSales.revenue),
    // Null rather than 0 when nothing was viewed: a conversion rate over no
    // traffic is unknown, not zero.
    conversion_pct: cur.views > 0 ? Math.round((nowSales.orders / cur.views) * 1000) / 10 : null,
    series,
    top_products,
    traffic_unavailable
  };
}
