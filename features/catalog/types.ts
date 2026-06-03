// Marketplace read models. CatalogProduct = canonical product (admin-owned);
// Offer = a seller's B2C terms; CatalogListItem = a catalog product joined to
// its effective (lowest in-stock) offer for storefront cards/pages.
export type CatalogProduct = {
  id: string;
  slug: string;
  name: string;
  description: string;
  condition: "new" | "refurbished";
  images: string[];
  specs: Record<string, string>;
  processor: string | null;
  brand_slug: string;
  category_slug: string;
  hsn_code: string | null;
  rating_avg: number;
  rating_count: number;
  review_count: number;
};

export type Offer = {
  id: string;
  catalog_product_id: string;
  seller_id: string;
  price: number;
  mrp: number;
  stock: number;
  sku: string | null;
  cod_available: boolean;
  free_delivery: boolean;
  delivery_eta_days: number | null;
  approval_status: "pending" | "approved" | "rejected";
  visible: boolean;
};

// A catalog product plus its effective offer (the lowest in-stock price shown
// on the storefront). seller_count powers the "available from N sellers" note.
export type CatalogListItem = CatalogProduct & {
  price: number;          // effective (lowest in-stock) offer price
  mrp: number;            // that offer's MRP
  discount_pct: number | null;
  seller_count: number;
};
