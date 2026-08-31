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
  // Same — only the detail fetch joins product_variants. Empty/absent means
  // this product has no variants (stock/price live on the product itself).
  variants?: ProductVariant[];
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
};
