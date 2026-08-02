import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthEmailMap } from "./_auth-users";
import type { OrderStatus } from "@/features/orders/types";

// ----------- Behavior dashboard -------------------------------------------
// Customer purchase behavior, wishlist behavior, seller performance, and the
// order-status funnel. All in-JS reductions over `.select()` rows, matching
// the existing pragmatic style in getAdminDashboard() rather than a new SQL
// RPC — revisit with an RPC if any of these tables grow large enough for the
// row-fetch cost to matter.

const ORDER_STATUSES: OrderStatus[] = [
  "pending_payment",
  "placed",
  "confirmed",
  "packed",
  "shipped",
  "delivered",
  "cancelled",
  "rejected"
];

export type BehaviorDashboard = {
  customer: {
    aov: number;
    repeat_rate_pct: number;
    payment_mix: { razorpay_pct: number; cod_pct: number };
    top_spenders: { user_id: string; email: string | null; total_spent: number; orders_count: number }[];
  };
  wishlist: {
    top_products: { product_id: string; name: string; slug: string; wishlist_count: number }[];
    conversion_pct: number;
  };
  sellers: {
    leaderboard: { seller_id: string; business_name: string; revenue: number; orders_count: number }[];
  };
  funnel: {
    by_status: Record<OrderStatus, number>;
    abandonment_pct: number;
  };
};

export async function getBehaviorDashboard(): Promise<BehaviorDashboard> {
  const sb = await supabaseServer();
  const since90 = new Date();
  since90.setDate(since90.getDate() - 90);

  const [
    recentPaid,
    allPaidByUser,
    funnelCounts,
    wishlistPairsRes,
    purchasedItemsRes,
    sellerItemsRes
  ] = await Promise.all([
    // AOV + payment mix, last 90 days.
    sb.from("orders").select("total, payment_method").eq("payment_status", "paid").gte("placed_at", since90.toISOString()),
    // Repeat-purchase rate + top spenders, all-time.
    sb.from("orders").select("user_id, total").eq("payment_status", "paid"),
    // Order-status funnel — one cheap head-count per status.
    Promise.all(
      ORDER_STATUSES.map(status =>
        sb.from("orders").select("id", { count: "exact", head: true }).eq("status", status)
      )
    ),
    sb.from("wishlist_items").select("user_id, product_id"),
    // Only product_id-keyed items count here — some order_items key by
    // offer_id instead (marketplace v2), so this undercounts conversion for
    // those. Known limitation, not a bug.
    sb
      .from("order_items")
      .select("product_id, order:orders!inner(user_id, payment_status)")
      .eq("order.payment_status", "paid")
      .not("product_id", "is", null),
    sb
      .from("order_items")
      .select("seller_id, order_id, line_total, order:orders!inner(payment_status)")
      .eq("order.payment_status", "paid")
      .not("seller_id", "is", null)
  ]);

  if (recentPaid.error) throw recentPaid.error;
  if (allPaidByUser.error) throw allPaidByUser.error;
  if (wishlistPairsRes.error) throw wishlistPairsRes.error;
  if (purchasedItemsRes.error) throw purchasedItemsRes.error;
  if (sellerItemsRes.error) throw sellerItemsRes.error;

  // --- Customer: AOV + payment mix (last 90 days) ---
  const recent = recentPaid.data ?? [];
  const aov = recent.length ? Math.round(recent.reduce((s, o) => s + o.total, 0) / recent.length) : 0;
  const razorpayCount = recent.filter(o => o.payment_method === "razorpay").length;
  const payment_mix = {
    razorpay_pct: recent.length ? Math.round((razorpayCount / recent.length) * 100) : 0,
    cod_pct: recent.length ? Math.round(((recent.length - razorpayCount) / recent.length) * 100) : 0
  };

  // --- Customer: repeat rate + top spenders (all-time) ---
  const spendByUser = new Map<string, { count: number; total: number }>();
  for (const o of allPaidByUser.data ?? []) {
    const agg = spendByUser.get(o.user_id) ?? { count: 0, total: 0 };
    agg.count += 1;
    agg.total += o.total;
    spendByUser.set(o.user_id, agg);
  }
  const customerCount = spendByUser.size;
  const repeatCount = [...spendByUser.values()].filter(a => a.count > 1).length;
  const repeat_rate_pct = customerCount ? Math.round((repeatCount / customerCount) * 100) : 0;

  const topSpenderIds = [...spendByUser.entries()]
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 10)
    .map(([userId]) => userId);
  const emailById = await getAuthEmailMap();
  const top_spenders = topSpenderIds.map(userId => ({
    user_id: userId,
    email: emailById.get(userId) ?? null,
    total_spent: spendByUser.get(userId)!.total,
    orders_count: spendByUser.get(userId)!.count
  }));

  // --- Wishlist: top products ---
  const wishlistPairs = wishlistPairsRes.data ?? [];
  const wishlistCountByProduct = new Map<string, number>();
  for (const w of wishlistPairs) {
    wishlistCountByProduct.set(w.product_id, (wishlistCountByProduct.get(w.product_id) ?? 0) + 1);
  }
  const topWishlistedIds = [...wishlistCountByProduct.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([productId]) => productId);
  let top_products: BehaviorDashboard["wishlist"]["top_products"] = [];
  if (topWishlistedIds.length > 0) {
    const { data: products, error } = await sb.from("products").select("id, name, slug").in("id", topWishlistedIds);
    if (error) throw error;
    const byId = new Map((products ?? []).map(p => [p.id, p]));
    top_products = topWishlistedIds
      .map(id => {
        const p = byId.get(id);
        return p ? { product_id: id, name: p.name, slug: p.slug, wishlist_count: wishlistCountByProduct.get(id)! } : null;
      })
      .filter((p): p is BehaviorDashboard["wishlist"]["top_products"][number] => p !== null);
  }

  // --- Wishlist: conversion (purchased after wishlisted, by user+product) ---
  type PurchasedRow = { product_id: string; order: { user_id: string } | { user_id: string }[] };
  const purchasedSet = new Set<string>();
  for (const row of (purchasedItemsRes.data ?? []) as unknown as PurchasedRow[]) {
    const order = Array.isArray(row.order) ? row.order[0] : row.order;
    if (order?.user_id) purchasedSet.add(`${order.user_id}:${row.product_id}`);
  }
  const convertedCount = wishlistPairs.filter(w => purchasedSet.has(`${w.user_id}:${w.product_id}`)).length;
  const conversion_pct = wishlistPairs.length ? Math.round((convertedCount / wishlistPairs.length) * 100) : 0;

  // --- Sellers: revenue leaderboard ---
  type SellerItemRow = { seller_id: string; order_id: string; line_total: number };
  const revenueBySeller = new Map<string, { revenue: number; orders: Set<string> }>();
  for (const row of (sellerItemsRes.data ?? []) as unknown as SellerItemRow[]) {
    const agg = revenueBySeller.get(row.seller_id) ?? { revenue: 0, orders: new Set<string>() };
    agg.revenue += row.line_total;
    agg.orders.add(row.order_id);
    revenueBySeller.set(row.seller_id, agg);
  }
  const topSellerIds = [...revenueBySeller.entries()].sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 10);
  let leaderboard: BehaviorDashboard["sellers"]["leaderboard"] = [];
  if (topSellerIds.length > 0) {
    const { data: sellers, error } = await sb
      .from("sellers")
      .select("user_id, business_name")
      .in(
        "user_id",
        topSellerIds.map(([id]) => id)
      );
    if (error) throw error;
    const nameById = new Map((sellers ?? []).map(s => [s.user_id, s.business_name]));
    leaderboard = topSellerIds.map(([sellerId, agg]) => ({
      seller_id: sellerId,
      business_name: nameById.get(sellerId) ?? "—",
      revenue: agg.revenue,
      orders_count: agg.orders.size
    }));
  }

  // --- Funnel ---
  const by_status = Object.fromEntries(
    ORDER_STATUSES.map((status, i) => [status, funnelCounts[i].count ?? 0])
  ) as Record<OrderStatus, number>;
  const totalOrders = Object.values(by_status).reduce((s, n) => s + n, 0);
  const abandonment_pct = totalOrders ? Math.round((by_status.pending_payment / totalOrders) * 100) : 0;

  return {
    customer: { aov, repeat_rate_pct, payment_mix, top_spenders },
    wishlist: { top_products, conversion_pct },
    sellers: { leaderboard },
    funnel: { by_status, abandonment_pct }
  };
}
