-- 059_footer_seller_policy_link.sql
-- Surfaces the new /seller-policy page (seller policy & agreement) in the
-- footer's "Sell" column. The existing "Commission" and "Logistics" entries
-- were placeholders pointing at /seller/apply; they now deep-link into the
-- relevant clauses, and a direct "Seller policy" link is added.
--
-- Rewrites the whole "Sell" column so it mirrors components/Footer.defaults.ts
-- exactly (that file is the fallback when the cms_sections row is missing, and
-- the two must stay identical). Matches the column by heading, not by index,
-- so a reordered footer still updates correctly.
--
-- Idempotent: re-running converges to the same payload.

begin;

update cms_sections
   set payload = jsonb_set(
     payload,
     '{columns}',
     (
       select jsonb_agg(
                case
                  when col->>'heading' = 'Sell'
                  then jsonb_set(col, '{links}', $links$[
                    {"label": "Become a seller",  "href": "/sell"},
                    {"label": "Seller dashboard", "href": "/seller/dashboard"},
                    {"label": "Seller policy",    "href": "/seller-policy"},
                    {"label": "Commission",       "href": "/seller-policy#commission"},
                    {"label": "Logistics",        "href": "/seller-policy#fulfilment"}
                  ]$links$::jsonb)
                  else col
                end
                order by ord
              )
         from jsonb_array_elements(payload->'columns') with ordinality as t(col, ord)
     )
   )
 where surface = 'footer'
   and payload ? 'columns'
   and exists (
     select 1
       from jsonb_array_elements(payload->'columns') c
      where c->>'heading' = 'Sell'
   );

commit;
