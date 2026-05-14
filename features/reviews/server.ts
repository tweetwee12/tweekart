import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import type { Review } from "./types";

export async function listReviews(productId: string, limit = 20): Promise<Review[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("reviews")
    .select("*")
    .eq("product_id", productId)
    .eq("status", "approved")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as Review[];
}

// True if the user has at least one delivered order containing this product.
// Used to flag reviews as "verified_purchase = true".
export async function hasUserPurchasedProduct(userId: string, productId: string): Promise<boolean> {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("order_items")
    .select("orders!inner(user_id, status)", { count: "exact", head: true })
    .eq("product_id", productId)
    .eq("orders.user_id", userId)
    .in("orders.status", ["delivered", "shipped"])
    .limit(1);
  return (data?.length ?? 0) > 0;
}

// Recompute and persist the product's rating_avg + rating_count after a review write.
async function recalcProductRating(productId: string) {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("reviews")
    .select("rating")
    .eq("product_id", productId)
    .eq("status", "approved");
  const ratings = (data ?? []).map((r: { rating: number }) => r.rating);
  const count = ratings.length;
  const avg = count > 0 ? Math.round((ratings.reduce((s, n) => s + n, 0) / count) * 10) / 10 : 0;
  await sb
    .from("products")
    .update({ rating_avg: avg, rating_count: count, review_count: count })
    .eq("id", productId);
}

export async function upsertReview(
  userId: string,
  productId: string,
  draft: { rating: 1 | 2 | 3 | 4 | 5; title: string; body: string }
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const sb = await supabaseServer();
  const verified = await hasUserPurchasedProduct(userId, productId);
  const { error } = await sb.from("reviews").upsert(
    {
      product_id: productId,
      user_id: userId,
      rating: draft.rating,
      title: draft.title || null,
      body: draft.body || null,
      verified_purchase: verified,
      // Verified reviews go straight to approved; everything else queues for moderation.
      status: verified ? "approved" : "pending"
    },
    { onConflict: "product_id,user_id" }
  );
  if (error) return { ok: false, reason: error.message };
  await recalcProductRating(productId);
  return { ok: true };
}

export async function getUserReview(userId: string, productId: string): Promise<Review | null> {
  const sb = await supabaseServer();
  const { data } = await sb
    .from("reviews")
    .select("*")
    .eq("user_id", userId)
    .eq("product_id", productId)
    .maybeSingle();
  return (data as Review) ?? null;
}
