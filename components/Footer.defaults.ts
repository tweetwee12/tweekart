import type { FooterPayload } from "@/features/cms/types";

// Fallback used when the cms_sections row for the footer is missing.
// Mirrors the seed in lib/supabase/migrations/008_footer_cms_seed.sql so the
// rendered footer stays identical whether the row exists or not.
export const DEFAULT_FOOTER: FooterPayload = {
  tagline:
    "India's online shopping platform — get all your favorite products in one place. B2C, B2B, and agent-led sales — all on one platform.",
  columns: [
    {
      heading: "Shop",
      links: [
        { label: "All products", href: "/products" },
        { label: "Refurbished", href: "/products?tag=refurbished" },
        { label: "Flash sale", href: "/products?tag=flash-sale" },
        { label: "New arrivals", href: "/products?sort=new" },
        { label: "Brands", href: "/products" }
      ]
    },
    {
      heading: "B2B",
      links: [
        { label: "Bulk pricing", href: "/b2b/products" },
        { label: "MOQ products", href: "/b2b/products" },
        { label: "Become a buyer", href: "/b2b/apply" },
        { label: "Request quote", href: "/b2b/apply" }
      ]
    },
    {
      heading: "Sell",
      links: [
        { label: "Become a seller", href: "/sell" },
        { label: "Seller dashboard", href: "/seller/dashboard" },
        { label: "Seller policy", href: "/seller-policy" },
        { label: "Commission", href: "/seller-policy#commission" },
        { label: "Logistics", href: "/seller-policy#fulfilment" }
      ]
    },
    {
      heading: "Help",
      links: [
        { label: "Contact", href: "/contact" },
        { label: "Returns", href: "/returns" },
        { label: "Shipping", href: "/shipping" },
        { label: "Buyer protection", href: "/buyer-protection" },
        { label: "Track order", href: "/account/orders" }
      ]
    },
    {
      heading: "Company",
      links: [
        { label: "About", href: "/about" },
        { label: "Careers", href: "/careers" },
        { label: "Press", href: "/press" },
        { label: "Blog", href: "/blog" }
      ]
    }
  ],
  social: [],
  payment_icons: [],
  app_badges: {},
  legal: {
    copyright_text: "© 2026 Tweekart. All rights reserved.",
    privacy_href: "/privacy",
    terms_href: "/terms",
    gst_text: ""
  }
};
