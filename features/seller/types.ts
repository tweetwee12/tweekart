import { MAX_PRODUCT_IMAGES, MAX_PRODUCT_VIDEOS } from "@/lib/product-media";
import { MAX_VARIANT_LABEL_LENGTH } from "@/lib/variant-group";
import {
  isPackageSize,
  MAX_PACKAGE_CM,
  MAX_PACKAGE_KG,
  MIN_PACKAGE_CM,
  MIN_PACKAGE_KG,
  type PackageSize
} from "@/lib/shipping-package";
import { isWarrantyMonths, MAX_WARRANTY_MONTHS } from "@/lib/warranty";
import { parseSizeChart, type SizeChart } from "@/lib/size-chart";
import { DEFAULT_RETURN_POLICY, DEFAULT_RETURN_WINDOW_DAYS, isReturnPolicy, RETURN_WINDOW_OPTIONS, type ReturnPolicy } from "@/lib/return-policy";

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
  videos: string[];
  sku: string | null;
  hsn_code: string | null;
  approval_status: SellerApprovalStatus;
  visible: boolean;
  rejection_reason: string | null;
  submitted_at: string | null;
  rejected_at: string | null;
  // Variation group (migration 051). Null when this is a standalone listing,
  // which is most of them.
  variant_group_id: string | null;
  variant_label: string | null;
  /**
   * No package size and weight stated: checkout can only charge the flat
   * fee and Ekart cannot be booked. Every listing needs one (the form has
   * required it since mid-September; older listings may predate that).
   */
  package_missing?: boolean;
};

export type DashboardSummary = {
  revenue_30d: number;
  orders_today: number;
  pending_payouts: number;
  low_stock: Array<{ id: string; name: string; stock: number; slug: string }>;
  recent_rejections: Array<{ id: string; name: string; slug: string; rejection_reason: string; rejected_at: string }>;
};

// --- Dashboard traffic + sales metrics ------------------------------------

/**
 * The windows the dashboard offers. Each one compares against the immediately
 * preceding window of the same length, so "7 days" reads against the 7 days
 * before it — the only comparison that answers "is this better than it was".
 *
 * `yesterday` is a full closed day rather than "last 24 hours": a seller
 * checking at 9am wants yesterday's finished number, not a window that is
 * three-quarters last night.
 */
export const DASHBOARD_RANGES = ["yesterday", "7d", "30d", "1y"] as const;
export type DashboardRange = (typeof DASHBOARD_RANGES)[number];

export const DASHBOARD_RANGE_LABELS: Record<DashboardRange, string> = {
  yesterday: "Yesterday",
  "7d": "7 days",
  "30d": "30 days",
  "1y": "1 year"
};

/** What the previous window is called, for the delta caption under each KPI. */
export const DASHBOARD_RANGE_PREVIOUS: Record<DashboardRange, string> = {
  yesterday: "day before",
  "7d": "previous 7 days",
  "30d": "previous 30 days",
  "1y": "previous year"
};

export function isDashboardRange(v: unknown): v is DashboardRange {
  return typeof v === "string" && (DASHBOARD_RANGES as readonly string[]).includes(v);
}

/** One number plus what it was last period. `change_pct` is null when the previous period was zero — a percentage would be undefined. */
export type MetricDelta = { current: number; previous: number; change_pct: number | null };

export type SellerTrafficPoint = { date: string; views: number; clicks: number; orders: number };

export type SellerDashboardMetrics = {
  range: DashboardRange;
  from: string;
  to: string;
  /** Chart granularity — a year of daily bars is unreadable, so 1y buckets by month. */
  bucket: "day" | "month";
  views: MetricDelta;
  clicks: MetricDelta;
  /** Distinct sessions that opened a listing, i.e. people rather than page loads. */
  viewers: MetricDelta;
  orders: MetricDelta;
  units: MetricDelta;
  revenue: MetricDelta;
  /** Orders per 100 views, ×100 for display. Derived, so it has no "previous" of its own. */
  conversion_pct: number | null;
  series: SellerTrafficPoint[];
  top_products: Array<{ product_id: string; name: string; slug: string; views: number; clicks: number }>;
  /**
   * True when the traffic RPCs are missing — migration 062 has not been applied
   * yet. The dashboard then shows sales (which never depended on it) and says
   * plainly that traffic is not being counted, rather than rendering zeros that
   * read as "nobody looked at your products".
   */
  traffic_unavailable: boolean;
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
  // Which variant (color/size/...) was bought, if any — for fulfillment.
  variant_attributes: Record<string, string> | null;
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
  /** Paid online (Razorpay), so cancelling refunds the customer. */
  paid_online: boolean;
  /** Who cancelled this parcel on its own, and why (117). */
  cancelled_by: string | null;
  cancel_reason: string | null;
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
  /** Only listings with no package size/weight stated. */
  missingPackage?: boolean;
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
  category: string;
  stock: number;
  price: number;
  approval_status: SellerApprovalStatus;
  visible: boolean;
};

// Listing-status tabs on the Inventory page (primary tab row). Derived from a
// product's approval_status + visible flag, not a stored column:
//   active   = approved AND visible   (live, selling)
//   pending  = approval_status "pending"  (awaiting review)
//   rejected = approval_status "rejected"
//   hidden   = approved AND NOT visible   (approved but taken off sale)
export const INVENTORY_LISTING_TABS = ["all", "active", "pending", "rejected", "hidden"] as const;
export type InventoryListingFilter = (typeof INVENTORY_LISTING_TABS)[number];
export type InventoryListingStatus = Exclude<InventoryListingFilter, "all">;

// Derive a row's listing status. approval_status takes precedence over visible:
// a rejected/pending product is never "active"/"hidden".
export function listingStatusOf(p: { approval_status: SellerApprovalStatus; visible: boolean }): InventoryListingStatus {
  if (p.approval_status === "rejected") return "rejected";
  if (p.approval_status === "pending") return "pending";
  return p.visible ? "active" : "hidden";
}

// Stock-status tabs on the Inventory page (with counts). "low" excludes 0.
export const INVENTORY_STOCK_TABS = ["all", "low", "out"] as const;
export type InventoryStockFilter = (typeof INVENTORY_STOCK_TABS)[number];

export const INVENTORY_SORTS = ["stock_asc", "stock_desc", "name", "price_desc"] as const;
export type InventorySort = (typeof INVENTORY_SORTS)[number];

export type SellerInventoryFilter = {
  listing?: InventoryListingFilter;
  stock?: InventoryStockFilter;
  category?: string;
  q?: string; // name or SKU
  sort?: InventorySort;
};

// Rows plus the metadata the Inventory controls need. Both count sets are scoped
// by category+search so those filters change them; beyond that:
//   listingCounts — independent of the active listing/stock tab (the primary row)
//   counts (stock) — scoped by the active listing tab (the secondary row nests
//                    inside the selected listing status)
export type SellerInventoryView = {
  rows: SellerInventoryRow[];
  counts: { all: number; low: number; out: number };
  listingCounts: { all: number; active: number; pending: number; rejected: number; hidden: number };
  categories: string[];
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

// --- Growth report (Reports page) ----------------------------------------

// change_pct is null when the previous period had zero — a percentage would
// be undefined (or infinite) in that case, so the UI shows "New" instead.
export type SellerGrowthKpi = {
  current: number;
  previous: number;
  change_pct: number | null;
};

export type SellerGrowthPoint = { date: string; revenue: number; orders: number };

export type SellerGrowthTopProduct = { name: string; qty: number; revenue: number };

export type SellerGrowthReport = {
  from: string;
  to: string;
  kpis: {
    revenue: SellerGrowthKpi;
    orders: SellerGrowthKpi;
    units: SellerGrowthKpi;
    aov: SellerGrowthKpi;
  };
  series: SellerGrowthPoint[];
  top_products: SellerGrowthTopProduct[];
  status_breakdown: Array<{ status: SellerOrderStatus; count: number }>;
};

// --- B2B pricing tiers ----------------------------------------------------

// One editable quantity tier. id is present for existing rows (display only —
// saving replaces the whole ladder), absent for newly added rows.
export type TierInput = {
  label: string;
  min_qty: number;
  max_qty: number | null; // null = open-ended (highest tier only)
  unit_price: number;
};

// A B2B-available product with its current active tier ladder, for the seller
// Pricing page.
export type SellerB2BProduct = {
  id: string;
  name: string;
  slug: string;
  retail_price: number; // products.price — the storefront reference price
  moq: number; // b2b_moq ?? 1
  tiers: Array<TierInput & { id: string }>;
};

// Validate a whole tier ladder for one product. Mirrors the pricing engine's
// expectations (findActiveTier): bands must not overlap, and only the highest
// tier may be open-ended. An empty ladder is valid (clears B2B pricing). Errors
// are human-readable messages the editor renders inline.
export function validateTierLadder(
  tiers: TierInput[]
): { ok: true; value: TierInput[] } | { ok: false; errors: string[] } {
  if (tiers.length === 0) return { ok: true, value: [] };

  const cleaned = tiers.map(t => ({
    label: (t.label ?? "").toString().trim(),
    min_qty: Math.floor(Number(t.min_qty)),
    max_qty: t.max_qty == null || (t.max_qty as unknown) === "" ? null : Math.floor(Number(t.max_qty)),
    unit_price: Math.floor(Number(t.unit_price))
  }));

  const errors: string[] = [];
  cleaned.forEach((t, i) => {
    const n = i + 1;
    if (!t.label) errors.push(`Tier ${n}: add a label.`);
    if (!Number.isFinite(t.min_qty) || t.min_qty < 1) errors.push(`Tier ${n}: minimum quantity must be at least 1.`);
    if (t.max_qty != null && (!Number.isFinite(t.max_qty) || t.max_qty < t.min_qty))
      errors.push(`Tier ${n}: maximum must be blank or greater than or equal to the minimum.`);
    if (!Number.isFinite(t.unit_price) || t.unit_price < 0) errors.push(`Tier ${n}: enter a price of 0 or more.`);
  });

  const sorted = [...cleaned].sort((a, b) => a.min_qty - b.min_qty);
  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i];
    if (t.max_qty == null && i !== sorted.length - 1) {
      errors.push("Only the highest tier can be open-ended (leave its maximum blank).");
    }
    if (i > 0) {
      const prev = sorted[i - 1];
      const prevHi = prev.max_qty ?? Number.MAX_SAFE_INTEGER;
      if (t.min_qty <= prevHi) errors.push(`Tiers "${prev.label}" and "${t.label}" overlap on quantity.`);
    }
  }

  if (errors.length > 0) return { ok: false, errors: Array.from(new Set(errors)) };
  return { ok: true, value: sorted };
}

export type ProductChannel = "b2c" | "b2b";

// One variant combination (e.g. Color=Red, Size=M) a seller has actually
// listed, with its own image(s) and stock. price/mrp null = inherit the
// parent product's — a seller only sets one when it genuinely differs.
export type ProductVariantDraft = {
  attributes: Record<string, string>;
  sku?: string | null;
  price?: number | null;
  mrp?: number | null;
  stock: number;
  images: string[];
};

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
  videos: string[];
  specs: Record<string, string>;
  b2b_moq?: number | null;
  hsn_code?: string | null;
  sku?: string | null;
  // Shipping package (migration 056). The seller picks `package_size` first and
  // the three dimensions arrive pre-filled from that preset, so these four
  // always travel together. Required for every listing — a parcel with no
  // stated size and weight cannot be quoted or picked up.
  package_size?: PackageSize | null;
  package_length_cm?: number | null;
  package_width_cm?: number | null;
  package_height_cm?: number | null;
  package_weight_kg?: number | null;
  // Warranty in whole months (migration 058). Asked only for electronics and
  // appliances — WARRANTY_PARENT_SLUGS — so null here is routine: it means the
  // category was never asked, not that the seller skipped a question. 0 is a
  // deliberate "No warranty". The form enforces the answer where it is asked
  // for, because only it knows the chosen category's PARENT; this validator
  // sees a sub-category slug and can only check the range.
  warranty_months?: number | null;
  // Migration 093. The size chart is offered for clothing and footwear (the
  // form decides); return terms are asked of every listing, defaulting to
  // the platform rule — returnable within 7 days.
  size_chart?: SizeChart | null;
  return_policy?: ReturnPolicy;
  return_window_days?: number;
  // Present only for a category with configured attributes (migration 046).
  // When set, `stock`/`images` above are the DERIVED totals (sum of variant
  // stock, union of variant images) — computed by the form before submit —
  // not independently entered.
  variants?: ProductVariantDraft[] | null;
  // Variant group (migration 051). Set only when this draft is being created
  // as a variation OF an existing listing: `variant_of` is that
  // listing's id, and the server joins the new product to its family. Both
  // fields are ignored on update — a listing never changes family through
  // the edit form.
  variant_of?: string | null;
  variant_label?: string | null;   // e.g. '128 GB'; required when variant_of is set
  // The SOURCE listing's own variation label. Only sent on the first variation,
  // when the original is becoming a family member and has no label of its
  // own yet; ignored once the group exists. Distinct from `variant_label`
  // above, which names the NEW listing.
  source_variant_label?: string | null;
};

/**
 * The listing a variation is being copied from (migration 051).
 *
 * Unlike CatalogTemplate this DOES carry price and MOQ: a variation starts
 * as a copy of a listing the seller already owns, so pre-filling the price
 * they set is helpful (they then edit it — variations often cost
 * different amounts, which is the whole point of separate listings). Stock
 * is deliberately NOT carried over: it is the one field that is never right
 * to copy.
 */
export type VariationSource = {
  id: string;
  name: string;
  description: string;
  category_slug: string;
  brand_slug: string | null;
  condition: "new" | "refurbished";
  channel: ProductChannel;
  hsn_code: string | null;
  images: string[];
  videos: string[];
  specs: Record<string, string>;
  base_price: number;
  discount_price: number | null;
  b2b_moq: number | null;
  // Shipping package (migration 056). Carried over like price: two capacities
  // of the same phone ship in the same box. Null when the source predates the
  // migration, in which case the variation form asks from scratch.
  package_size: PackageSize | null;
  package_length_cm: number | null;
  package_width_cm: number | null;
  package_height_cm: number | null;
  package_weight_kg: number | null;
  /**
   * Warranty in months (migration 058). Carried over like the package: the
   * 256 GB phone is covered for exactly as long as the 128 GB one. Null when
   * the source predates the migration or sits outside the warranty
   * categories, in which case the form asks (or doesn't) from scratch.
   */
  warranty_months: number | null;
  /** Size chart and return terms (093), carried over like the warranty. */
  size_chart: SizeChart | null;
  return_policy: ReturnPolicy;
  return_window_days: number;
  /** Null until this listing gains its first sibling. */
  variant_group_id: string | null;
  /** The source's own variation label; null means the form must ask for it. */
  variant_label: string | null;
  /** Listings already in the family, counting the source. 1 when standalone. */
  group_size: number;
  /** How many more the family can take before MAX_VARIANT_GROUP_SIZE. */
  slots_left: number;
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

export type PackageDraft = Pick<
  ProductDraft,
  "package_size" | "package_length_cm" | "package_width_cm" | "package_height_cm" | "package_weight_kg"
>;

/** The four package fields' problems, by field; empty when they are all good. */
export function packageErrors(d: Partial<PackageDraft>): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isPackageSize(d.package_size)) {
    errors.package_size = "Pick the package size you will ship in";
  }
  for (const [key, label] of [
    ["package_length_cm", "Length"],
    ["package_width_cm", "Width"],
    ["package_height_cm", "Height"]
  ] as const) {
    const cm = d[key];
    if (typeof cm !== "number" || !Number.isFinite(cm) || cm < MIN_PACKAGE_CM || cm > MAX_PACKAGE_CM) {
      errors[key] = `${label} must be between ${MIN_PACKAGE_CM} and ${MAX_PACKAGE_CM} cm`;
    }
  }
  const weightKg = d.package_weight_kg;
  if (typeof weightKg !== "number" || !Number.isFinite(weightKg) || weightKg < MIN_PACKAGE_KG || weightKg > MAX_PACKAGE_KG) {
    errors.package_weight_kg = `Enter a weight between ${MIN_PACKAGE_KG} and ${MAX_PACKAGE_KG} kg`;
  }
  return errors;
}

export function validateProductDraft(d: Partial<ProductDraft>): { ok: true; value: ProductDraft } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!d.name?.trim()) errors.name = "Required";
  if (!d.description?.trim()) errors.description = "Required";
  if (!d.category_slug?.trim()) errors.category_slug = "Required";
  if (d.condition !== "new" && d.condition !== "refurbished") errors.condition = "Pick one";
  if (d.channel !== "b2c" && d.channel !== "b2b") errors.channel = "Pick a selling channel";
  if (typeof d.base_price !== "number" || d.base_price <= 0) errors.base_price = "Enter a price greater than 0";
  if (d.discount_price != null && (typeof d.discount_price !== "number" || d.discount_price <= 0 || d.discount_price >= (d.base_price ?? 0))) {
    errors.discount_price = "Must be less than the MRP";
  }
  if (typeof d.stock !== "number" || d.stock < 0 || !Number.isInteger(d.stock)) errors.stock = "Enter a whole number ≥ 0";
  if (!Array.isArray(d.images) || d.images.length === 0) errors.images = "Add at least one image";
  else if (d.images.length > MAX_PRODUCT_IMAGES) errors.images = `Up to ${MAX_PRODUCT_IMAGES} images allowed`;
  if (d.videos != null && (!Array.isArray(d.videos) || d.videos.length > MAX_PRODUCT_VIDEOS)) {
    errors.videos = `Up to ${MAX_PRODUCT_VIDEOS} videos allowed`;
  }
  // MOQ rules depend on channel: B2B listings must declare an MOQ ≥ 1; B2C listings ignore it.
  if (d.channel === "b2b") {
    if (typeof d.b2b_moq !== "number" || d.b2b_moq < 1) errors.b2b_moq = "B2B listings need an MOQ of at least 1";
  } else if (d.b2b_moq != null && (typeof d.b2b_moq !== "number" || d.b2b_moq < 1)) {
    errors.b2b_moq = "MOQ must be at least 1";
  }

  // HSN is mandatory (GST compliance); SKU stays optional. A GST HSN code is
  // 4–8 digits.
  const hsn = d.hsn_code?.trim() ?? "";
  if (hsn.length === 0) errors.hsn_code = "Required";
  else if (!/^\d{4,8}$/.test(hsn)) errors.hsn_code = "HSN must be 4–8 digits";
  const sku = d.sku?.trim() ?? "";
  if (sku.length > 64) errors.sku = "SKU must be 64 characters or fewer";

  // Shipping package (migration 056). Required, not optional: delivery is
  // quoted on max(weight, L×W×H/5000), so a listing missing any of the four
  // cannot be shipped — and a listing that can't ship has no business being
  // approved. The form pre-fills the dimensions from the chosen size, so this
  // costs the seller one tap plus the weight.
  Object.assign(errors, packageErrors(d));

  // Warranty (migration 058). Only the range is checked: whether the question
  // is asked at all depends on the category's PARENT, which this validator
  // never sees — the form gates that (see the warranty check in ProductForm's
  // submit, alongside the source-label one). null is the normal value for the
  // categories that aren't asked.
  if (d.warranty_months != null && !isWarrantyMonths(d.warranty_months)) {
    errors.warranty_months = `Pick a warranty of up to ${MAX_WARRANTY_MONTHS} months`;
  }

  const sizeChart = parseSizeChart(d.size_chart ?? null);
  if (!sizeChart.ok) errors.size_chart = sizeChart.error;
  if (d.return_policy != null && !isReturnPolicy(d.return_policy)) errors.return_policy = "Pick a return option";
  if (
    d.return_window_days != null &&
    d.return_policy !== "non_returnable" &&
    !(RETURN_WINDOW_OPTIONS as readonly number[]).includes(d.return_window_days)
  ) {
    errors.return_window_days = `Pick ${RETURN_WINDOW_OPTIONS.join(", ")} days`;
  }

  // A variation must say what makes it different, or the storefront thumbnail
  // has no label and the group reads as five identical products. Only
  // required when this draft is actually joining a family — a standalone
  // listing has no label and no group.
  const variantLabel = d.variant_label?.trim() ?? "";
  const sourceVariantLabel = d.source_variant_label?.trim() ?? "";
  // Length is checked whenever a label is supplied at all, not only when
  // creating a variation — the edit form sends one for a listing that is
  // already in a group, so a seller can correct a typo.
  if (variantLabel.length > MAX_VARIANT_LABEL_LENGTH) {
    errors.variant_label = `Use ${MAX_VARIANT_LABEL_LENGTH} characters or fewer`;
  }
  if (d.variant_of) {
    if (variantLabel.length === 0) errors.variant_label = "Required";
    // Only sent when the original still needs naming; the form omits it once
    // the group exists, so an empty value here is not an error on its own.
    if (sourceVariantLabel.length > MAX_VARIANT_LABEL_LENGTH) {
      errors.source_variant_label = `Use ${MAX_VARIANT_LABEL_LENGTH} characters or fewer`;
    }
    if (sourceVariantLabel.length > 0 && sourceVariantLabel.toLowerCase() === variantLabel.toLowerCase()) {
      errors.variant_label = "Give this one a different name from the original";
    }
  }

  // Variants: each needs a whole-number stock ≥ 0. The form computes
  // top-level stock/images as derived totals BEFORE calling this, so no
  // special-casing of those two checks is needed here.
  //
  // A variant image is OPTIONAL. It used to be mandatory, which is wrong for
  // the commonest variant of all: a t-shirt in S/M/L/XL is one photograph, and
  // demanding four copies of it stopped sellers listing sizes at all. Every
  // read path already falls back to the listing's own images when a variant
  // has none (product page, cart, checkout), and the listing itself still has
  // to carry at least one image — checked above.
  if (Array.isArray(d.variants) && d.variants.length > 0) {
    const seenKeys = new Set<string>();
    d.variants.forEach((v, i) => {
      const n = i + 1;
      if (!Array.isArray(v.images)) errors.variants = `Variant ${n}: images must be a list`;
      if (typeof v.stock !== "number" || v.stock < 0 || !Number.isInteger(v.stock)) errors.variants = `Variant ${n}: stock must be a whole number ≥ 0`;
      if (v.mrp != null && (typeof v.mrp !== "number" || v.mrp <= 0)) errors.variants = `Variant ${n}: MRP must be greater than 0`;
      // Checkout charges the variant's own price when it has one (migration
      // 047), so a zero or negative one would sell the item for nothing.
      if (v.price != null && (typeof v.price !== "number" || v.price <= 0)) errors.variants = `Variant ${n}: price must be greater than 0`;
      if (v.price != null && v.mrp != null && v.price >= v.mrp) errors.variants = `Variant ${n}: price must be less than MRP`;
      const key = Object.entries(v.attributes)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, val]) => `${k}:${val}`)
        .join("|");
      if (seenKeys.has(key)) errors.variants = `Variant ${n}: duplicate combination`;
      seenKeys.add(key);
    });
  }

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
      videos: Array.isArray(d.videos) ? d.videos : [],
      specs: d.specs ?? {},
      b2b_moq: d.channel === "b2b" ? d.b2b_moq! : null,
      hsn_code: hsn.length > 0 ? hsn : null,
      sku: sku.length > 0 ? sku : null,
      // Rounded to the precision the columns hold (numeric(5,1) / numeric(6,3)),
      // so what the seller sees echoed back is what Postgres stored. Non-null
      // by the time we get here — the checks above rejected anything else.
      package_size: d.package_size!,
      package_length_cm: round(d.package_length_cm!, 1),
      package_width_cm: round(d.package_width_cm!, 1),
      package_height_cm: round(d.package_height_cm!, 1),
      package_weight_kg: round(d.package_weight_kg!, 3),
      // Checked above, so anything non-null here is already a whole number of
      // months within range. Kept nullable: a listing outside the warranty
      // categories never states one.
      warranty_months: d.warranty_months ?? null,
      size_chart: sizeChart.ok ? sizeChart.value : null,
      return_policy: d.return_policy ?? DEFAULT_RETURN_POLICY,
      return_window_days: d.return_policy === "non_returnable" ? 0 : d.return_window_days ?? DEFAULT_RETURN_WINDOW_DAYS,
      variants: Array.isArray(d.variants) && d.variants.length > 0 ? d.variants : null,
      variant_of: d.variant_of?.trim() || null,
      // Passed through whenever supplied, not gated on variant_of: on update
      // there is no source listing, but the label still needs to reach the
      // server so an existing family member can be renamed.
      variant_label: variantLabel.length > 0 ? variantLabel : null,
      source_variant_label: d.variant_of && sourceVariantLabel.length > 0 ? sourceVariantLabel : null
    }
  };
}

/** Round to `dp` decimal places — matches the precision of the numeric columns. */
function round(n: number, dp: number): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}
