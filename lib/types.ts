export type Condition = "new" | "refurbished";

// One attribute combination (e.g. Color=Red, Size=M) a seller listed for a
// product — migration 046. price/mrp null means "inherit the parent product's".
export type ProductVariant = {
  id: string;
  attributes: Record<string, string>;
  sku: string | null;
  price: number | null;
  mrp: number | null;
  stock: number;
  images: string[];
};

/** The seller shown on a product page: identity a buyer can check, nothing private. */
import type { SizeChart } from "./size-chart";
import type { ReturnPolicy } from "./return-policy";

export type ProductSeller = {
  name: string;
  code: string | null;
  /** Pickup city — where the parcel leaves from. */
  ships_from: string | null;
  /** Year they started selling on Tweekart. */
  since: number | null;
  /** GSTIN proved with the GST department's OTP (migration 070). */
  gst_verified: boolean;
  /**
   * Set when the seller may deliver only within one state — no GSTIN, or a
   * composition taxpayer (migration 102) — to that state's name. Null: anywhere.
   * Optional so app builds that predate it read a missing key as "anywhere".
   */
  delivers_only_within?: string | null;
};

export type Product = {
  id: string;
  slug: string;
  name: string;
  brand: string;
  brand_slug: string;
  category: string;
  category_slug: string;
  condition: Condition;
  price: number;
  mrp: number;
  discount_pct: number | null;
  stock: number;
  images: string[];
  specs: Record<string, string>;
  rating_avg: number;
  rating_count: number;
  review_count: number;
  cod_available: boolean;
  free_delivery: boolean;
  delivery_eta_days: number | null;
  approval_status: "approved" | "pending" | "rejected";
  visible: boolean;
  processor: string | null;
  // Only populated on the product detail fetch (getProductBySlug); listing
  // queries omit it to keep rows lean.
  description?: string | null;
  // Months of warranty cover (migration 058), on the detail fetch only.
  // Undefined = not fetched; null = the seller was never asked (a listing
  // outside electronics/appliances, or one predating the migration); 0 = an
  // explicit "No warranty". See lib/warranty.ts.
  warranty_months?: number | null;
  // Same — only the detail fetch joins product_variants. Empty/absent means
  // this product has no variants (stock/price live on the product itself).
  variants?: ProductVariant[];
  // The variation group this listing belongs to (migration 051), including
  // this product itself. Absent for a standalone listing, and for a family
  // whose other members are all currently unbuyable — see
  // getVariantGroupSiblings.
  siblings?: VariantGroupSibling[];
  /**
   * Lowest and highest price across the listing's variants — listing cards
   * only, and only when it has variants. A card showing the parent price for a
   * listing whose sizes cost different amounts misquotes most of them.
   */
  variant_price_min?: number;
  variant_price_max?: number;
  /** Size chart and return terms (migration 093) — product page only. */
  size_chart?: SizeChart | null;
  return_policy?: ReturnPolicy;
  return_window_days?: number;
  /** Who sells it — product page only. Absent on listings with no seller row (admin catalogue). */
  seller?: ProductSeller | null;
  // This listing's own variation label, e.g. '128 GB'. Null for a standalone
  // product. Distinct from the `label` on a VariantGroupSibling, which falls
  // back to the product name when unset — page titles need the raw value, or
  // an unlabelled listing would render its name twice.
  variant_label?: string | null;
};

/**
 * One thumbnail in the PDP "Similar Products" strip: a sibling LISTING of
 * the same item in another variation, with its own page and its own price.
 *
 * Deliberately flat and pre-resolved rather than a full Product — the strip
 * only ever renders a thumbnail, a label and a price, and one of these is
 * built per member on every PDP render.
 */
export type VariantGroupSibling = {
  id: string;
  slug: string;
  name: string;
  price: number;
  mrp: number;
  image: string | null;
  /** Thumbnail caption, e.g. '64 GB'. Falls back to the product name. */
  label: string;
  /**
   * False when this variation is sold out. It stays in the strip — the buyer
   * should know the variation exists — but renders dimmed and captioned.
   */
  in_stock: boolean;
  /** True for the product whose page this is — rendered selected, not linked. */
  is_current: boolean;
};

export type ListingFilters = {
  q?: string;
  brand?: string[];
  processor?: string[];
  condition?: Condition[];
  priceMin?: number;
  priceMax?: number;
  category?: string;
  sort?: "relevance" | "price-asc" | "price-desc" | "discount" | "new";
  page?: number;
  // Rows per page. Defaults to PAGE_SIZE (the paginated listing grid); the
  // homepage all-products feed asks for ALL_PRODUCTS_PAGE_SIZE per scroll.
  // Clamped to MAX_PAGE_SIZE in listProducts.
  pageSize?: number;
};
