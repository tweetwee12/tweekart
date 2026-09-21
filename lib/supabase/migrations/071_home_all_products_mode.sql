-- 071_home_all_products_mode.sql
--
-- "Show all products on the home page" — one switch on the admin CMS page.
--
-- When it is on the home page keeps its banners (the hero slider and the promo
-- banner sliders) and its category tiles — the tiles stay because with the
-- rails gone they are the only way out of the feed into a category. Below
-- those, a single infinite-scroll grid shows every live product, newest first,
-- 50 at a time. The curated sections (product rails, flash sale, brand
-- spotlight, testimonials, service highlights) are hidden, NOT deleted —
-- switching it off restores the curated home page exactly as it was configured.
--
-- The switch lives in cms_sections as a config row (surface 'home',
-- kind 'home_mode', payload {"enabled": …, "title": …, "sort": …}) so it is
-- edited, cached and audit-logged by the same CMS plumbing as the sections.
-- It is not a rendered section: getHomePage() in features/cms/queries.ts
-- filters kind = 'home_mode' out of the section list, and the admin CMS page
-- keeps it out of the order/visibility list.
--
-- `active` must stay TRUE: the storefront reads cms_sections with the anon
-- client, whose policy is `using (active)` (migration 066), so an inactive row
-- would be invisible to the very page that needs to read the switch. The on/off
-- state is payload.enabled, never `active`.
--
-- Seeded as disabled, so applying this migration changes nothing on its own.

insert into cms_sections (surface, slot, kind, payload, position, active)
select 'home', 'home_mode', 'home_mode', '{"enabled": false, "title": "All products", "sort": "newest"}'::jsonb, 1000, true
where not exists (
  select 1 from cms_sections where surface = 'home' and kind = 'home_mode'
);

-- An earlier revision of this file seeded sort 'relevance' (order by rating),
-- which reads as an arbitrary mix on a whole-catalogue feed; the default is now
-- 'newest'. Rewrite that seed where it is still exactly as seeded — untouched
-- and switched off — so a database that already ran the old version lands on
-- the same default as a fresh one. A curator who actually chose best-rated has
-- changed something else about the row (enabled it, or renamed the heading),
-- so their choice is left alone.
update cms_sections
   set payload = '{"enabled": false, "title": "All products", "sort": "newest"}'::jsonb,
       updated_at = now()
 where surface = 'home'
   and kind = 'home_mode'
   and payload = '{"enabled": false, "title": "All products", "sort": "relevance"}'::jsonb;
