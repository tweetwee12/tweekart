export type SellerApprovalStatus = "pending" | "approved" | "rejected";

export type SellerProduct = {
  id: string;
  slug: string;
  name: string;
  category: string;
  condition: "new" | "refurbished";
  price: number;
  mrp: number;
  stock: number;
  images: string[];
  sku: string | null;
  hsn_code: string | null;
  approval_status: SellerApprovalStatus;
  visible: boolean;
  rejection_reason: string | null;
  submitted_at: string | null;
  rejected_at: string | null;
};

export type DashboardSummary = {
  revenue_30d: number;
  orders_today: number;
  pending_payouts: number;
  low_stock: Array<{ id: string; name: string; stock: number; slug: string }>;
  recent_rejections: Array<{ id: string; name: string; slug: string; rejection_reason: string; rejected_at: string }>;
};

export type SellerOrderStatus =
  | "placed"
  | "confirmed"
  | "packed"
  | "shipped"
  | "delivered"
  | "cancelled";

export type SellerReturnStatus =
  | "none"
  | "requested"
  | "approved"
  | "received"
  | "refunded"
  | "rejected";

export type SellerOrderItemLine = {
  id: string;                  // order_item id
  product_name: string;
  qty: number;
  unit_price: number;
  line_total: number;
};

// One row per order (not per order_item). An order with N of the seller's
// items renders as a single grouped row.
export type SellerOrder = {
  order_id: string;
  order_no: string;
  status: SellerOrderStatus;
  buyer_city: string;          // never full address — see spec
  placed_at: string;
  items: SellerOrderItemLine[];
  total_for_seller: number;
  return_status: SellerReturnStatus;
};

// One order's full detail for the seller order page. Only placed_at and
// delivered_at are real per-status timestamps (orders tracks no confirmed/
// packed/shipped times), so the timeline dates the ends and marks the middle
// steps by linear progress.
export type SellerOrderDetail = SellerOrder & {
  delivered_at: string | null;
  estimated_delivery_at: string | null;
};

// Kept as an alias so existing callers (transitionOrderStatus signature) compile.
export type SellerOrderItem = SellerOrderItemLine & {
  order_id: string;
  order_no: string;
  status: SellerOrderStatus;
  buyer_city: string;
  placed_at: string;
};

// Stock at or below this reads as "low" across the seller surface (dashboard
// low-stock list and the inventory page).
export const LOW_STOCK_THRESHOLD = 5;

// Rows per page on the paginated seller lists (Products, Orders).
export const SELLER_PAGE_SIZE = 20;

// One page of results plus the metadata a pager needs.
export type Paged<T> = {
  rows: T[];
  total: number; // total matching rows (for Orders, within the scan window — see windowed)
  page: number; // 1-based
  pageSize: number;
  // Orders group order_items in-app, so they paginate over a bounded scan
  // window rather than the whole table; true means the window was full and
  // `total` may undercount older matches. Products paginate in the DB (never set).
  windowed?: boolean;
};

export type ProductFilter = {
  q?: string; // case-insensitive name match
  status?: SellerApprovalStatus | "all";
  page?: number;
};

export type OrderFilter = {
  q?: string; // matches order number or any item name
  status?: SellerOrderStatus | "all";
  from?: string; // yyyy-mm-dd, inclusive
  to?: string; // yyyy-mm-dd, inclusive
  page?: number;
};

// A buyer-raised return on an order containing this seller's items. `returns`
// carries no seller_id, so rows are scoped via the seller's order_items and
// `items` holds only this seller's lines from that order.
export type SellerReturn = {
  id: string;
  order_id: string;
  order_no: string;
  status: Exclude<SellerReturnStatus, "none">;
  reason: string;
  // Order-level refund in whole rupees (like orders.total) — not this seller's
  // share. Recorded/displayed only; never crosses the Razorpay paise boundary
  // (see features/admin/components/ReturnsWorkflow.tsx).
  refund_amount: number | null;
  created_at: string;
  decided_at: string | null;
  items: SellerOrderItemLine[];
  total_for_seller: number;
};

export type SellerInventoryRow = {
  id: string;
  name: string;
  slug: string;
  sku: string | null;
  stock: number;
  price: number;
  approval_status: SellerApprovalStatus;
  visible: boolean;
};

export type EarningsRow = {
  date: string;
  order_no: string;
  item_name: string;
  qty: number;
  gross: number;
  commission_pct: number;
  commission_amount: number;
  net: number;
};

export type Payout = {
  id: string;
  period_start: string;
  period_end: string;
  gross: number;
  commission_pct: number;
  commission_amount: number;
  net: number;
  status: "pending" | "payable" | "processing" | "paid" | "failed";
  paid_at: string | null;
  utr: string | null;
};

export type ProductChannel = "b2c" | "b2b";

export type ProductDraft = {
  name: string;
  description: string;
  category_slug: string;
  brand_slug?: string | null;      // optional; resolved to brand_id server-side
  brand_name?: string | null;      // only honored on admin paths (create new brand)
  condition: "new" | "refurbished";
  channel: ProductChannel;
  base_price: number;
  discount_price?: number | null;
  stock: number;
  images: string[];
  specs: Record<string, string>;
  b2b_moq?: number | null;
  hsn_code?: string | null;
  sku?: string | null;
};

// A product offered to sellers as a starting point. Carries only the
// descriptive fields the ProductForm pre-fills — never price/stock/SKU.
export type CatalogTemplate = {
  id: string;
  name: string;
  description: string;
  category_slug: string;
  condition: "new" | "refurbished";
  hsn_code: string | null;
  images: string[];
  specs: Record<string, string>;
  is_catalog_template: boolean;
};

export function validateProductDraft(d: Partial<ProductDraft>): { ok: true; value: ProductDraft } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!d.name?.trim()) errors.name = "Required";
  if (!d.description?.trim()) errors.description = "Required";
  if (!d.category_slug?.trim()) errors.category_slug = "Required";
  if (d.condition !== "new" && d.condition !== "refurbished") errors.condition = "Pick one";
  if (d.channel !== "b2c" && d.channel !== "b2b") errors.channel = "Pick a selling channel";
  if (typeof d.base_price !== "number" || d.base_price <= 0) errors.base_price = "Enter a price greater than 0";
  if (d.discount_price != null && (typeof d.discount_price !== "number" || d.discount_price <= 0 || d.discount_price >= (d.base_price ?? 0))) {
    errors.discount_price = "Must be less than the base price";
  }
  if (typeof d.stock !== "number" || d.stock < 0 || !Number.isInteger(d.stock)) errors.stock = "Enter a whole number ≥ 0";
  if (!Array.isArray(d.images) || d.images.length === 0) errors.images = "Add at least one image";
  // MOQ rules depend on channel: B2B listings must declare an MOQ ≥ 1; B2C listings ignore it.
  if (d.channel === "b2b") {
    if (typeof d.b2b_moq !== "number" || d.b2b_moq < 1) errors.b2b_moq = "B2B listings need an MOQ of at least 1";
  } else if (d.b2b_moq != null && (typeof d.b2b_moq !== "number" || d.b2b_moq < 1)) {
    errors.b2b_moq = "MOQ must be at least 1";
  }

  // HSN + SKU are optional. Validate HSN format only when a value is entered;
  // a GST HSN code is 4–8 digits.
  const hsn = d.hsn_code?.trim() ?? "";
  if (hsn.length > 0 && !/^\d{4,8}$/.test(hsn)) errors.hsn_code = "HSN must be 4–8 digits";
  const sku = d.sku?.trim() ?? "";
  if (sku.length > 64) errors.sku = "SKU must be 64 characters or fewer";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name: d.name!.trim(),
      description: d.description!.trim(),
      category_slug: d.category_slug!.trim(),
      brand_slug: (d.brand_slug ?? "")?.toString().trim() || null,
      brand_name: (d.brand_name ?? "")?.toString().trim() || null,
      condition: d.condition!,
      channel: d.channel!,
      base_price: d.base_price!,
      discount_price: d.discount_price ?? null,
      stock: d.stock!,
      images: d.images!,
      specs: d.specs ?? {},
      b2b_moq: d.channel === "b2b" ? d.b2b_moq! : null,
      hsn_code: hsn.length > 0 ? hsn : null,
      sku: sku.length > 0 ? sku : null
    }
  };
}
