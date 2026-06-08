import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

// ----------- Dashboard ---------------------------------------------------

export async function getAdminDashboard() {
  const sb = await supabaseServer();
  const now = new Date();
  const startToday = new Date(now);
  startToday.setHours(0, 0, 0, 0);
  const startWeek = new Date(now);
  startWeek.setDate(now.getDate() - 7);
  const startMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [
    revToday,
    revWeek,
    revMonth,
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
    sb.from("orders").select("total").gte("placed_at", startWeek.toISOString()).eq("payment_status", "paid"),
    sb.from("orders").select("total").gte("placed_at", startMonth.toISOString()).eq("payment_status", "paid"),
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
      today: sumTotal(revToday.data),
      week: sumTotal(revWeek.data),
      month: sumTotal(revMonth.data)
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
