export type Condition = "new" | "refurbished";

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
