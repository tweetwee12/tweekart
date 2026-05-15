export type HeroSlide = {
  image_url: string;
  href: string;
  alt?: string;
};

export type HeroPayload = {
  eyebrow?: string;
  title?: string;
  title_accent?: string;
  subtitle?: string;
  cta_label?: string;
  cta_href?: string;
  secondary_label?: string;
  secondary_href?: string;
  media_kind?: "image" | "video";
  media_url?: string;
  poster_url?: string;
  // When present, hero renders as a Flipkart/Amazon-style image carousel
  // and ignores the legacy title/subtitle/cta fields.
  slides?: HeroSlide[];
};

export type CategoryCardsPayload = {
  cards: Array<{
    slug: string;
    name: string;
    icon: string;
    image_url?: string;
    href: string;
  }>;
};

export type ProductRowPayload = {
  eyebrow?: string;
  title: string;
  view_all_href?: string;
  tag: "refurbished" | "new-arrivals";
};

export type FlashSalePayload = {
  eyebrow?: string;
  title: string;
  view_all_href?: string;
  end_date?: string; // ISO
};

export type BrandSpotlightPayload = {
  title: string;
  brands: Array<{ name: string; logo_url: string; href: string }>;
};

export type TestimonialsPayload = {
  title: string;
  items: Array<{ quote: string; author: string; role?: string; rating?: number }>;
};

export type ServiceHighlightsPayload = {
  items: Array<{ icon: string; title: string; subtitle: string }>;
};

export type DualBannerPayload = {
  banners: Array<{ image_url: string; href: string; alt?: string }>;
};

export type CmsSection =
  | { id: string; position: number; kind: "hero"; payload: HeroPayload }
  | { id: string; position: number; kind: "category_strip"; payload: CategoryCardsPayload }
  | { id: string; position: number; kind: "product_row"; payload: ProductRowPayload }
  | { id: string; position: number; kind: "flash_sale"; payload: FlashSalePayload }
  | { id: string; position: number; kind: "brand_spotlight"; payload: BrandSpotlightPayload }
  | { id: string; position: number; kind: "testimonials"; payload: TestimonialsPayload }
  | { id: string; position: number; kind: "service_highlights"; payload: ServiceHighlightsPayload }
  | { id: string; position: number; kind: "dual_banner"; payload: DualBannerPayload };
