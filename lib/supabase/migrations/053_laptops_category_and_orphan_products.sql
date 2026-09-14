-- 053_laptops_category_and_orphan_products.sql
-- Re-home the two products migration 021 left uncategorised, and add the
-- Laptops category the catalog has been missing since then.
--
-- Background: 021 replaced the demo electronics categories with the 14
-- PC-hardware ones and detached (category_id = null) any product pointing at a
-- removed category. Two seed catalog templates were caught by that and never
-- reassigned:
--   * Dell XPS 13 Plus  — was on the deleted `laptops` category
--   * Pixel Buds Pro    — was on the deleted `audio` category
--
-- `laptops` was never recreated, so no laptop could be listed on the store at
-- all. This adds it as a sub of the Electronics parent from migration 052 and
-- files the Dell there. The earbuds go to Audio & Wearables under Mobile &
-- Accessories, where true-wireless audio belongs in the taxonomy.
--
-- Commission: Laptops inherits the 12.00 default; adjust on /admin/categories.
--
-- Idempotent: the product updates are guarded on `category_id is null`, so
-- re-running never overrides a category an admin has since set by hand.

begin;

-- 1. Laptops, as a sub-category of Electronics. `icon` is a lucide export name.
insert into categories (slug, name, icon, parent_id)
values (
  'laptops',
  'Laptops',
  'Laptop',
  (select id from categories where slug = 'electronics')
)
on conflict (slug) do update
  set name = excluded.name,
      icon = excluded.icon,
      parent_id = coalesce(categories.parent_id, excluded.parent_id);

-- 2. File the two orphans.
update products
set category_id = (select id from categories where slug = 'laptops')
where slug = 'dell-xps-13' and category_id is null;

update products
set category_id = (select id from categories where slug = 'audio-wearables')
where slug = 'pixel-buds-pro' and category_id is null;

commit;
