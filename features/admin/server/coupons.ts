import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

// ----------- Coupons -----------------------------------------------------

export type CouponKind = "percent" | "flat" | "free_shipping";

export type AdminCouponRow = {
  id: string;
  code: string;
  kind: CouponKind;
  value: number;
  min_subtotal: number;
  max_discount: number | null;
  valid_from: string | null;
  valid_to: string | null;
  usage_limit: number | null;
  per_user_limit: number;
  first_order_only: boolean;
  active: boolean;
  created_at: string;
  redemptions: number;
};

export async function listCoupons(): Promise<AdminCouponRow[]> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("coupons")
    .select("id, code, kind, value, min_subtotal, max_discount, valid_from, valid_to, usage_limit, per_user_limit, first_order_only, active, created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;

  const coupons = data ?? [];
  if (coupons.length === 0) return [];

  // Tally redemptions per coupon
  const { data: reds } = await sb
    .from("coupon_redemptions")
    .select("coupon_id");
  const tally = new Map<string, number>();
  for (const r of reds ?? []) {
    tally.set(r.coupon_id as string, (tally.get(r.coupon_id as string) ?? 0) + 1);
  }

  return coupons.map(c => ({
    id: c.id,
    code: c.code,
    kind: c.kind as CouponKind,
    value: c.value,
    min_subtotal: c.min_subtotal,
    max_discount: c.max_discount,
    valid_from: c.valid_from,
    valid_to: c.valid_to,
    usage_limit: c.usage_limit,
    per_user_limit: c.per_user_limit,
    first_order_only: c.first_order_only,
    active: c.active,
    created_at: c.created_at,
    redemptions: tally.get(c.id) ?? 0
  }));
}
