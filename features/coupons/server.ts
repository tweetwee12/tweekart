import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import type { AppliedCoupon, Coupon, CouponError } from "./types";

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
      const { count: orderCount } = await sb
        .from("orders")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("payment_status", "paid");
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
