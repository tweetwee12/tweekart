export type OrderStatus =
  | "pending_payment"
  | "placed"
  | "confirmed"
  | "packed"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "rejected";

export type PaymentMethod = "razorpay" | "cod";
export type PaymentStatus = "pending" | "paid" | "failed" | "refunded";

export type OrderItem = {
  product_id: string;
  name: string;
  brand: string | null;
  condition: "new" | "refurbished";
  image: string | null;
  unit_price: number;
  qty: number;
  line_total: number;
  // Which variant (color/size/...) was bought, if any — migration 047.
  variant_id?: string | null;
  variant_attributes?: Record<string, string> | null;
};

export type OrderTotals = {
  subtotal: number;
  discount: number;
  delivery_fee: number;
  tax: number;
  total: number;
};

export type Order = {
  id: string;
  order_no: string;
  status: OrderStatus;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  totals: OrderTotals;
  items: OrderItem[];
  address_snapshot: {
    name: string;
    phone: string;
    line1: string;
    line2: string | null;
    city: string;
    state: string;
    pincode: string;
  };
  estimated_delivery_at: string | null;
  razorpay_order_id: string | null;
};

export type RevalidationIssue =
  | { product_id: string; kind: "unavailable"; reason: "deleted" | "unpublished" | "out_of_stock" }
  | { product_id: string; kind: "qty_capped"; available: number }
  | { product_id: string; kind: "price_changed"; old_price: number; new_price: number };

export type CouponResult =
  | { ok: true; applied: { code: string; label: string; discount: number; waives_delivery: boolean } }
  | { ok: false; reason: string; message: string };

export type CheckoutRevalidation = {
  valid: boolean;
  totals: OrderTotals;
  issues: RevalidationIssue[];
  cod_eligible: boolean;
  cod_reason?: string;
  // Buy-now mode only: the single line for summary display, plus the coupon
  // outcome (cart mode resolves the coupon silently from the stored cart code).
  items?: OrderItem[];
  coupon?: CouponResult;
};
