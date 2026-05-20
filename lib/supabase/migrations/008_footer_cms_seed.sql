-- 008_footer_cms_seed.sql
-- Seeds the single 'footer' surface row in cms_sections so the admin
-- /admin/footer editor has content to load on first deploy.
-- Idempotent: re-running is a no-op once the row exists.

insert into cms_sections (surface, slot, kind, position, active, payload)
select
  'footer', 'footer', 'footer', 0, true,
  $${
    "tagline": "India's marketplace for new and refurbished electronics. B2C, B2B, and agent-led sales — all on one platform.",
    "columns": [
      {"heading": "Shop", "links": [
        {"label": "All products", "href": "/products"},
        {"label": "Refurbished", "href": "/products?tag=refurbished"},
        {"label": "Flash sale", "href": "/products?tag=flash-sale"},
        {"label": "New arrivals", "href": "/products?sort=new"},
        {"label": "Brands", "href": "/products"}
      ]},
      {"heading": "B2B", "links": [
        {"label": "Bulk pricing", "href": "/b2b/products"},
        {"label": "MOQ products", "href": "/b2b/products"},
        {"label": "Become a buyer", "href": "/b2b/apply"},
        {"label": "Request quote", "href": "/b2b/apply"}
      ]},
      {"heading": "Sell", "links": [
        {"label": "Become a seller", "href": "/seller/apply"},
        {"label": "Seller dashboard", "href": "/seller/dashboard"},
        {"label": "Commission", "href": "/seller/apply"},
        {"label": "Logistics", "href": "/seller/apply"}
      ]},
      {"heading": "Help", "links": [
        {"label": "Contact", "href": "/contact"},
        {"label": "Returns", "href": "/returns"},
        {"label": "Shipping", "href": "/shipping"},
        {"label": "Buyer protection", "href": "/buyer-protection"},
        {"label": "Track order", "href": "/account/orders"}
      ]},
      {"heading": "Company", "links": [
        {"label": "About", "href": "/about"},
        {"label": "Careers", "href": "/careers"},
        {"label": "Press", "href": "/press"},
        {"label": "Blog", "href": "/blog"}
      ]}
    ],
    "social": [],
    "payment_icons": [],
    "app_badges": {},
    "legal": {
      "copyright_text": "© 2026 Tweekart. All rights reserved.",
      "privacy_href": "/privacy",
      "terms_href": "/terms",
      "gst_text": ""
    }
  }$$::jsonb
where not exists (
  select 1 from cms_sections where surface = 'footer' and kind = 'footer'
);
