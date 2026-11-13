import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { AppliedCoupon, Coupon, CouponError } from "./types";
import { EXPIRY_GRACE_MIN } from "@/lib/pricing";

/**
 * A coupon use stops counting when its order gave the customer nothing: the
 * order was cancelled or rejected, or it was never paid and has expired.
 * place_order records the use the moment the order is created — before
 * payment — and nothing ever released it, so a failed payment or a
 * cancellation used the coupon up for good, and abandoned checkouts ran
 * limited coupons out. The database releases it when an order is cancelled
 * (migration 111); this also covers an unpaid order between expiring and the
 * daily cron cancelling it. Run before counting uses, and before placing an
 * order (place_order counts them itself).
 */
export async function releaseDeadCouponUses(scope: { userId?: string | null; couponId?: string | null }): Promise<void> {
  if (!scope.userId && !scope.couponId) return;
  const sb = supabaseAdmin();
  let q = sb.from("coupon_redemptions").select("id, order_id").not("order_id", "is", null);
  if (scope.userId) q = q.eq("user_id", scope.userId);
  if (scope.couponId) q = q.eq("coupon_id", scope.couponId);
  const { data: uses, error } = await q.limit(1000);
  if (error || !uses?.length) return;
  const orderIds = [...new Set((uses as Array<{ order_id: string }>).map(u => u.order_id))];
  const { data: orders } = await sb.from("orders").select("id, status, expires_at").in("id", orderIds);
  // An unpaid order counts as dead only once it is past the grace a payment
  // under way gets (113) — the same moment cancel_expired_orders takes it.
  const now = Date.now() - EXPIRY_GRACE_MIN * 60_000;
  const dead = new Set(
    ((orders ?? []) as Array<{ id: string; status: string; expires_at: string | null }>)
      .filter(
        o =>
          o.status === "cancelled" ||
          o.status === "rejected" ||
          (o.status === "pending_payment" && !!o.expires_at && Date.parse(o.expires_at) < now)
      )
      .map(o => o.id)
  );
  const ids = (uses as Array<{ id: string; order_id: string }>).filter(u => dead.has(u.order_id)).map(u => u.id);
  if (ids.length === 0) return;
  const { error: delErr } = await sb.from("coupon_redemptions").delete().in("id", ids);
  if (delErr) console.error("[coupons] could not release dead coupon uses:", delErr.message);
}

function describe(c: Coupon): string {
  if (c.kind === "percent") return `${c.code} · ${c.value}% off`;
  if (c.kind === "flat") return `${c.code} · ₹${c.value.toLocaleString("en-IN")} off`;
  return `${c.code} · Free delivery`;
}

// Pure: given coupon + subtotal, return the applied discount + flags.
// Time/usage validation is done in `validateCoupon`.
export function resolveDiscount(coupon: Coupon, subtotal: number): AppliedCoupon {
  if (coupon.kind === "free_shipping") {
    return { code: coupon.code, label: describe(coupon), discount: 0, waives_delivery: true };
  }
  if (coupon.kind === "flat") {
    return {
      code: coupon.code,
      label: describe(coupon),
      discount: Math.min(coupon.value, subtotal),
      waives_delivery: false
    };
  }
  // percent
  const raw = Math.floor((subtotal * coupon.value) / 100);
  const capped = coupon.max_discount != null ? Math.min(raw, coupon.max_discount) : raw;
  return {
    code: coupon.code,
    label: describe(coupon),
    discount: Math.min(capped, subtotal),
    waives_delivery: false
  };
}

// Validate a coupon for the given user + cart subtotal.
// Returns the *applied* coupon or a stable error code the UI can map to copy.
export async function validateCoupon(
  userId: string | null,
  code: string,
  subtotal: number
): Promise<{ ok: true; applied: AppliedCoupon } | { ok: false; reason: CouponError }> {
  const sb = await supabaseServer();
  const trimmed = code.trim().toUpperCase();
  const { data } = await sb.from("coupons").select("*").eq("code", trimmed).maybeSingle();
  const coupon = (data as Coupon | null) ?? null;
  if (!coupon) return { ok: false, reason: "not_found" };
  if (!coupon.active) return { ok: false, reason: "inactive" };

  const now = Date.now();
  if (coupon.valid_from && now < new Date(coupon.valid_from).getTime()) return { ok: false, reason: "not_started" };
  if (coupon.valid_to && now > new Date(coupon.valid_to).getTime()) return { ok: false, reason: "expired" };
  if (subtotal < coupon.min_subtotal) return { ok: false, reason: "below_min" };

  // Uses on cancelled or expired orders do not count against any limit.
  await releaseDeadCouponUses({ userId, couponId: coupon.usage_limit != null ? coupon.id : null });

  if (coupon.usage_limit != null) {
    const { count } = await sb
      .from("coupon_redemptions")
      .select("id", { count: "exact", head: true })
      .eq("coupon_id", coupon.id);
    if ((count ?? 0) >= coupon.usage_limit) return { ok: false, reason: "usage_exhausted" };
  }

  if (userId) {
    const { count: userCount } = await sb
      .from("coupon_redemptions")
      .select("id", { count: "exact", head: true })
      .eq("coupon_id", coupon.id)
      .eq("user_id", userId);
    if ((userCount ?? 0) >= coupon.per_user_limit) return { ok: false, reason: "user_limit" };

    if (coupon.first_order_only) {
      // Any order that went through counts — a COD order included (its
      // payment_status stays "pending" until delivery), not only a paid one.
      const { count: orderCount } = await sb
        .from("orders")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .not("status", "in", "(pending_payment,cancelled,rejected)");
      if ((orderCount ?? 0) > 0) return { ok: false, reason: "first_order_only" };
    }
  }

  return { ok: true, applied: resolveDiscount(coupon, subtotal) };
}

export function errorCopy(reason: CouponError, minSubtotal?: number): string {
  switch (reason) {
    case "not_found":
      return "Coupon not found";
    case "expired":
      return "This coupon has expired";
    case "not_started":
      return "This coupon isn't active yet";
    case "inactive":
      return "Coupon is no longer valid";
    case "below_min":
      return minSubtotal
        ? `Add ₹${minSubtotal.toLocaleString("en-IN")} more to use this coupon`
        : "Cart subtotal is below the minimum for this coupon";
    case "usage_exhausted":
      return "This coupon has been fully redeemed";
    case "user_limit":
      return "You've already used this coupon";
    case "first_order_only":
      return "This coupon is for first orders only";
  }
}

// Look up a stored coupon code for a logged-in cart and resolve against the current subtotal.
export async function resolveStoredCoupon(
  userId: string,
  cartId: string,
  subtotal: number
): Promise<AppliedCoupon | null> {
  const sb = await supabaseServer();
  const { data } = await sb.from("carts").select("applied_coupon_code").eq("id", cartId).maybeSingle();
  const code = data?.applied_coupon_code;
  if (!code) return null;
  const result = await validateCoupon(userId, code, subtotal);
  if (!result.ok) {
    // Coupon turned invalid (e.g. expired between renders) — drop it silently.
    await sb.from("carts").update({ applied_coupon_code: null }).eq("id", cartId);
    return null;
  }
  return result.applied;
}
