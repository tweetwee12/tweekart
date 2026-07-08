import type { B2BPromoBannerItem } from "@/features/cms/types";

// Where the B2B promo strip is stored in cms_sections. Client-safe (no
// server-only) so both the admin editor and the server reader can import it.
export const B2B_PROMO_SURFACE = "b2b_home";
export const B2B_PROMO_KIND = "b2b_promo";

// Shown when no b2b_promo section has been configured yet, and used to prefill
// the admin editor on first save.
export const DEFAULT_B2B_PROMO_BANNERS: B2BPromoBannerItem[] = [
  {
    eyebrow: "Bulk savings",
    title: "The more you buy, the less you pay",
    body: "Tiered wholesale pricing on every product — the unit price drops as your quantity climbs.",
    cta_label: "Shop now",
    href: "/b2b/products",
    theme: "navy"
  },
  {
    eyebrow: "Built for business",
    title: "GST invoicing & credit terms",
    body: "Every order ships with a GST invoice. Registered businesses get flexible credit terms.",
    cta_label: "Shop now",
    href: "/b2b/account",
    theme: "orange"
  }
];
