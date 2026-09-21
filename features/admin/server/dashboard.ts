import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

// ----------- Dashboard ---------------------------------------------------

/** One figure, what it was over the same span before, and the change between. */
export type AdminDelta = { current: number; previous: number; change_pct: number | null };

/**
 * No percentage when the previous span was zero — a division by zero is not a
 * number an admin can act on, and the card says "New" instead.
 */
function delta(current: number, previous: number): AdminDelta {
  return { current, previous, change_pct: previous > 0 ? Math.round(((current - previous) / previous) * 100) : null };
}

/**
 * Paid revenue per day across a window, oldest first, zero-filled.
 *
 * Bucketed in TS from rows we already fetch for the week total, so the
 * sparkline on the dashboard costs no extra query — and it is the same money
 * the card above it sums, never a separate reading that could disagree.
 */
function dailySeries(rows: { total: number; placed_at: string }[] | null, from: Date, days: number): number[] {
  const buckets = new Array<number>(days).fill(0);
  const dayMs = 86_400_000;
  for (const row of rows ?? []) {
    const i = Math.floor((new Date(row.placed_at).getTime() - from.getTime()) / dayMs);
    if (i >= 0 && i < days) buckets[i] += row.total;
  }
  return buckets;
}

export async function getAdminDashboard() {
  const sb = await supabaseServer();
  const now = new Date();
  const startToday = new Date(now);
  startToday.setHours(0, 0, 0, 0);
  const startYesterday = new Date(startToday);
  startYesterday.setDate(startToday.getDate() - 1);
  const startWeek = new Date(now);
  startWeek.setDate(now.getDate() - 7);
  const startPrevWeek = new Date(now);
  startPrevWeek.setDate(now.getDate() - 14);
  const startMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const startPrevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);

  const [
    revToday,
    revYesterday,
    revWeek,
    revPrevWeek,
    revMonth,
    revPrevMonth,
    ordersPlaced,
    ordersConfirmed,
    ordersAwaitingPay,
    productsPending,
    sellerAppsPending,
    b2bAwaiting,
    b2bAppsPending,
    reviewsPending,
    returnsRequested
  ] = await Promise.all([
    sb.from("orders").select("total").gte("placed_at", startToday.toISOString()).eq("payment_status", "paid"),
    sb
      .from("orders")
      .select("total")
      .gte("placed_at", startYesterday.toISOString())
      .lt("placed_at", startToday.toISOString())
      .eq("payment_status", "paid"),
    // placed_at comes along so the week's rows can also be bucketed per day.
    sb
      .from("orders")
      .select("total, placed_at")
      .gte("placed_at", startWeek.toISOString())
      .eq("payment_status", "paid"),
    sb
      .from("orders")
      .select("total")
      .gte("placed_at", startPrevWeek.toISOString())
      .lt("placed_at", startWeek.toISOString())
      .eq("payment_status", "paid"),
    sb.from("orders").select("total").gte("placed_at", startMonth.toISOString()).eq("payment_status", "paid"),
    // The whole of last month, not the same number of days into it — it is the
    // figure an admin already knows, and the card labels it as such.
    sb
      .from("orders")
      .select("total")
      .gte("placed_at", startPrevMonth.toISOString())
      .lt("placed_at", startMonth.toISOString())
      .eq("payment_status", "paid"),
    sb.from("orders").select("id", { count: "exact", head: true }).eq("status", "placed"),
    sb.from("orders").select("id", { count: "exact", head: true }).eq("status", "confirmed"),
    sb.from("orders").select("id", { count: "exact", head: true }).eq("status", "pending_payment"),
    sb.from("products").select("id", { count: "exact", head: true }).eq("approval_status", "pending"),
    sb.from("seller_applications").select("id", { count: "exact", head: true }).eq("status", "pending"),
    sb.from("b2b_orders").select("id", { count: "exact", head: true }).eq("status", "verification_pending"),
    sb.from("user_profiles").select("user_id", { count: "exact", head: true }).eq("role", "b2b_buyer").eq("b2b_verified", false),
    sb.from("reviews").select("id", { count: "exact", head: true }).eq("status", "pending"),
    sb.from("returns").select("id", { count: "exact", head: true }).eq("status", "requested")
  ]);

  const sumTotal = (rows: { total: number }[] | null) => (rows ?? []).reduce((s, r) => s + r.total, 0);

  return {
    revenue: {
      today: delta(sumTotal(revToday.data), sumTotal(revYesterday.data)),
      week: delta(sumTotal(revWeek.data), sumTotal(revPrevWeek.data)),
      month: delta(sumTotal(revMonth.data), sumTotal(revPrevMonth.data)),
      /** Paid revenue for each of the last 7 days, oldest first. */
      week_series: dailySeries(revWeek.data, startWeek, 7)
    },
    orders: {
      placed: ordersPlaced.count ?? 0,
      confirmed: ordersConfirmed.count ?? 0,
      awaiting_payment: ordersAwaitingPay.count ?? 0
    },
    alerts: {
      products_pending: productsPending.count ?? 0,
      seller_applications_pending: sellerAppsPending.count ?? 0,
      b2b_awaiting_verification: b2bAwaiting.count ?? 0,
      b2b_applications_pending: b2bAppsPending.count ?? 0,
      reviews_pending: reviewsPending.count ?? 0,
      returns_requested: returnsRequested.count ?? 0
    }
  };
}
