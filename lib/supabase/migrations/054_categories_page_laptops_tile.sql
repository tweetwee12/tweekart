-- 054_categories_page_laptops_tile.sql
-- Put the Laptops tile (migration 053) on the storefront /categories page.
--
-- That page renders the CMS taxonomy JSON in cms_sections (surface
-- "categories", kind "category_taxonomy"), which is a separate thing from the
-- real `categories` table — creating the Laptops category in 053 made
-- /products?category=laptops work but left no way to tap through to it from
-- the category browser. This adds it as the first Electronics sub-category,
-- matching the DEFAULT_TAXONOMY fallback in features/categories/taxonomy.ts.
--
-- jsonb_agg is ordered by the original array position so the mains keep their
-- on-screen order. Idempotent: the containment check skips the row if a
-- laptops sub is already there, so re-running is a no-op and an admin who
-- reorders or renames the tile in the CMS editor keeps their version.

begin;

update cms_sections
set payload = jsonb_set(
      payload,
      '{mains}',
      (
        select jsonb_agg(
                 case
                   when m->>'slug' = 'electronics'
                    and not (m->'subs' @> '[{"slug":"laptops"}]'::jsonb)
                   then jsonb_set(
                          m,
                          '{subs}',
                          '[{"slug":"laptops","name":"Laptops","icon":"Laptop"}]'::jsonb || (m->'subs')
                        )
                   else m
                 end
                 order by ord
               )
        from jsonb_array_elements(payload->'mains') with ordinality as t(m, ord)
      )
    ),
    updated_at = now()
where surface = 'categories'
  and kind = 'category_taxonomy'
  and payload->'mains' @> '[{"slug":"electronics"}]'::jsonb
  and not (payload->'mains' @> '[{"subs":[{"slug":"laptops"}]}]'::jsonb);

commit;
