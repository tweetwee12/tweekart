export type PriceTier = {
  id: string;
  label: string;
  min_qty: number;
  max_qty: number | null;   // null = unlimited
  unit_price: number;
};

export type B2BLineIssue =
  | { kind: "unavailable"; reason: "deleted" | "unpublished" | "not_b2b" | "out_of_stock" }
  | { kind: "below_moq"; moq: number }
  | { kind: "no_matching_tier" }
  | { kind: "qty_capped"; available: number };

export type B2BLine = {
  product_id: string;
  qty: number;
  product?: {
    slug: string;
    name: string;
    brand: string;
    condition: "new" | "refurbished";
    image: string | null;
    stock: number;
    moq: number;
    tiers: PriceTier[];
  };
  active_tier: PriceTier | null;
  unit_price: number;
  line_total: number;
  issues: B2BLineIssue[];
  blocks_checkout: boolean;
};

export type B2BTotals = {
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  /**
   * The one GST rate every line carries (112: each line at its product's own
   * rate); null when they differ. Absent on totals read back from an order.
   */
  gst_rate_pct?: number | null;
};

export type B2BCart = {
  lines: B2BLine[];
  totals: B2BTotals;
  can_checkout: boolean;
};

export type BankAccount = {
  id: string;
  beneficiary_name: string;
  account_number: string;
  ifsc: string;
  bank_name: string;
  branch: string | null;
};

export type B2BOrderStatus =
  | "verification_pending"
  | "payment_verified"
  | "rejected"
  | "confirmed"
  | "packed"
  | "shipped"
  | "delivered"
  | "cancelled";

export type B2BOrder = {
  id: string;
  order_no: string;
  status: B2BOrderStatus;
  totals: B2BTotals;
  items: Array<{
    product_id: string;
    name: string;
    brand: string | null;
    condition: "new" | "refurbished";
    image: string | null;
    qty: number;
    tier_label: string;
    unit_price: number;
    line_total: number;
    hsn_code: string | null;
    /** Frozen on the line when ordered (112); null before it — read as 18%. */
    gst_rate_pct: number | null;
  }>;
  address_snapshot: {
    name: string;
    phone: string;
    line1: string;
    line2: string | null;
    city: string;
    state: string;
    pincode: string;
  };
  /** The buyer's GSTIN, frozen when the order was placed (migration 107). */
  buyer_gstin: string | null;
};

export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;
export const RECEIPT_ALLOWED_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"] as const;
