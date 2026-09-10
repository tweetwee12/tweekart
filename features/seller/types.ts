import { MAX_PRODUCT_IMAGES, MAX_PRODUCT_VIDEOS } from "@/lib/product-media";
import { MAX_VARIANT_LABEL_LENGTH } from "@/lib/variant-group";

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
  // Colour family (migration 051). Null when this is a standalone listing,
  // which is most of them.
  variant_group_id: string | null;
  variant_label: string | null;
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
  // Present only for a category with configured attributes (migration 046).
  // When set, `stock`/`images` above are the DERIVED totals (sum of variant
  // stock, union of variant images) — computed by the form before submit —
  // not independently entered.
  variants?: ProductVariantDraft[] | null;
  // Variant group (migration 051). Set only when this draft is being created
  // as a colour variation OF an existing listing: `variant_of` is that
  // listing's id, and the server joins the new product to its family. Both
  // fields are ignored on update — a listing never changes family through
  // the edit form.
  variant_of?: string | null;
  variant_label?: string | null;   // e.g. 'Grey'; required when variant_of is set
  // The SOURCE listing's own swatch label. Only sent on the first variation,
  // when the original is becoming a family member and has no label of its
  // own yet; ignored once the group exists. Distinct from `variant_label`
  // above, which names the NEW listing.
  source_variant_label?: string | null;
};

/**
 * The listing a colour variation is being copied from (migration 051).
 *
 * Unlike CatalogTemplate this DOES carry price and MOQ: a variation starts
 * as a copy of a listing the seller already owns, so pre-filling the price
 * they set is helpful (they then edit it — different colours often cost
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
  /** Null until this listing gains its first sibling. */
  variant_group_id: string | null;
  /** The source's own swatch label; null means the form must ask for it. */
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

  // A variation must say what makes it different, or the storefront swatch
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

  // Variants: each needs its own image and a whole-number stock ≥ 0. The
  // form computes top-level stock/images as derived totals BEFORE calling
  // this, so no special-casing of those two checks is needed here.
  if (Array.isArray(d.variants) && d.variants.length > 0) {
    const seenKeys = new Set<string>();
    d.variants.forEach((v, i) => {
      const n = i + 1;
      if (!Array.isArray(v.images) || v.images.length === 0) errors.variants = `Variant ${n}: add at least one image`;
      if (typeof v.stock !== "number" || v.stock < 0 || !Number.isInteger(v.stock)) errors.variants = `Variant ${n}: stock must be a whole number ≥ 0`;
      if (v.mrp != null && (typeof v.mrp !== "number" || v.mrp <= 0)) errors.variants = `Variant ${n}: MRP must be greater than 0`;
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
