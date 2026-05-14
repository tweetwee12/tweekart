export type CouponKind = "percent" | "flat" | "free_shipping";

export type Coupon = {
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
};

export type AppliedCoupon = {
  code: string;
  label: string;
  discount: number;       // ₹ subtracted from subtotal (or shipping waived as 0)
  waives_delivery: boolean;
};

export type CouponError =
  | "not_found"
  | "expired"
  | "not_started"
  | "inactive"
  | "below_min"
  | "usage_exhausted"
  | "user_limit"
  | "first_order_only";
