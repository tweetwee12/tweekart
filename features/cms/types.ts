export type HeroSlide = {
  image_url: string;          // wide desktop banner (~1280×360)
  mobile_image_url?: string;  // optional phone banner shown at 2:1; falls back to image_url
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

// A horizontal rail of products (Amazon/Flipkart style), admin-configured from
// the CMS. `category_slug` empty/omitted = all categories (e.g. a homepage
// "New Arrivals" rail); `sort: "newest"` orders by listing date instead of
// relevance. Self-hides when the resulting query has no live products.
export type CategoryProductsPayload = {
  eyebrow?: string;
  title: string;
  category_slug?: string;
  sort?: "relevance" | "newest";
  view_all_href?: string;
};

export type FlashSalePayload = {
  eyebrow?: string;
  title: string;
  view_all_href?: string;
  end_date?: string; // ISO
  countdown_label?: string; // e.g. "Ends in" or "Launching in"
  countdown_done_label?: string; // e.g. "Sale ended" or "We're live!"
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

// B2B home promo strip — text/gradient banners (no image assets). Stored in
// cms_sections under surface 'b2b_home', kind 'b2b_promo'.
export type B2BPromoBannerItem = {
  eyebrow?: string;
  title: string;
  body?: string;
  cta_label?: string;
  href: string;
  theme?: "navy" | "orange";
};

export type B2BPromoPayload = { banners: B2BPromoBannerItem[] };

// The "show all products on the home page" switch. Stored as a config row in
// cms_sections (surface 'home', kind 'home_mode') and never rendered as a
// section — see features/cms/home-mode.ts for the whole contract.
export type HomeModePayload = {
  enabled: boolean;
  title?: string;                     // heading above the feed
  sort?: "relevance" | "newest";      // feed order
};

export type FooterColumn = {
  heading: string;
  links: Array<{ label: string; href: string }>;
};

export type FooterSocialPlatform = "instagram" | "x" | "youtube" | "facebook" | "linkedin";

export type FooterPayload = {
  tagline: string;
  columns: FooterColumn[];
  social: Array<{ platform: FooterSocialPlatform; url: string }>;
  payment_icons: Array<{ image_url: string; alt: string }>;
  app_badges: {
    google_play_href?: string;
    google_play_image_url?: string;
    app_store_href?: string;
    app_store_image_url?: string;
  };
  legal: {
    copyright_text: string;
    privacy_href: string;
    terms_href: string;
    gst_text: string;
  };
};

export type CmsSection =
  | { id: string; position: number; kind: "hero"; payload: HeroPayload }
  | { id: string; position: number; kind: "category_strip"; payload: CategoryCardsPayload }
  | { id: string; position: number; kind: "product_row"; payload: ProductRowPayload }
  | { id: string; position: number; kind: "category_products"; payload: CategoryProductsPayload }
  | { id: string; position: number; kind: "flash_sale"; payload: FlashSalePayload }
  | { id: string; position: number; kind: "brand_spotlight"; payload: BrandSpotlightPayload }
  | { id: string; position: number; kind: "testimonials"; payload: TestimonialsPayload }
  | { id: string; position: number; kind: "service_highlights"; payload: ServiceHighlightsPayload }
  | { id: string; position: number; kind: "dual_banner"; payload: DualBannerPayload };
