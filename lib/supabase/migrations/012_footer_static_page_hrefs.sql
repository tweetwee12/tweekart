-- 012_footer_static_page_hrefs.sql
-- The footer was seeded (008) with placeholder "/" hrefs for the Help and
-- Company columns and the legal privacy/terms links, because no destination
-- pages existed yet. Those pages now exist under the (store) route group, so
-- point the live footer row at them.
--
-- Targeted jsonb_set so admin-customized fields (tagline, social, payment
-- icons, app badges) are preserved. Guarded on the column headings at their
-- seeded indices so a reordered footer is left untouched.

update cms_sections
set payload =
  jsonb_set(
    jsonb_set(
      jsonb_set(
        jsonb_set(
          payload,
          '{legal,privacy_href}', '"/privacy"'::jsonb, false
        ),
        '{legal,terms_href}', '"/terms"'::jsonb, false
      ),
      '{columns,3}',
      '{"heading": "Help", "links": [
        {"label": "Contact", "href": "/contact"},
        {"label": "Returns", "href": "/returns"},
        {"label": "Shipping", "href": "/shipping"},
        {"label": "Buyer protection", "href": "/buyer-protection"},
        {"label": "Track order", "href": "/account/orders"}
      ]}'::jsonb,
      false
    ),
    '{columns,4}',
    '{"heading": "Company", "links": [
      {"label": "About", "href": "/about"},
      {"label": "Careers", "href": "/careers"},
      {"label": "Press", "href": "/press"},
      {"label": "Blog", "href": "/blog"}
    ]}'::jsonb,
    false
  )
where surface = 'footer'
  and kind = 'footer'
  and payload #>> '{columns,3,heading}' = 'Help'
  and payload #>> '{columns,4,heading}' = 'Company';
