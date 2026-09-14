-- 052_electronics_parent_category.sql
-- Give the real `categories` table an "Electronics" parent row and file the
-- PC-hardware/electronics categories under it.
--
-- Why: migration 021 seeded the 14 PC-hardware categories flat (no parent_id —
-- that column only arrived in 048), and 035 explicitly skipped Electronics when
-- it seeded the other taxonomy mains. So admin Category Management listed
-- Monitor, Graphics Card, RAM, CCTV… as 14 unrelated top-level categories with
-- no Electronics category to group, rename, image, price or extend. Every other
-- main on the /categories page had a home; Electronics did not.
--
-- This only regroups rows. products.category_id is untouched — a product on
-- `monitor` stays on `monitor`, keeps its commission and its attributes. The
-- storefront listings (/category/[slug], /products?category=) don't read
-- parent_id at all, so nothing there changes.
--
-- In the product-form option tree (features/categories/select-tree.ts) these
-- rows move from the CMS-taxonomy "Electronics" hint / "Other categories"
-- bucket to a real admin-owned Electronics group — same slug, so the
-- refurbished-condition rule (ELECTRONICS_PARENT_SLUG) keeps working, and the
-- 8 rows that used to fall into "Other categories" are now properly grouped.
--
-- Idempotent: re-running converges to the same tree.

begin;

-- 1. The parent. `icon` matches DEFAULT_TAXONOMY's Electronics main (lucide).
insert into categories (slug, name, icon)
values ('electronics', 'Electronics', 'Cpu')
on conflict (slug) do update set name = excluded.name;

-- 2. File the migration-021 PC-hardware rows under it. Only touches rows that
--    are still top-level, so a category an admin has since moved somewhere
--    else on purpose is left where they put it.
update categories
set parent_id = (select id from categories where slug = 'electronics')
where parent_id is null
  and slug in (
    -- the six DEFAULT_TAXONOMY Electronics subs
    'monitor', 'graphics-card', 'keyboard-mouse', 'cabinet', 'printer-scanner', 'speaker-headphone',
    -- the rest of the migration-021 catalog, which had no main at all
    'motherboard', 'ram', 'hdd-ssd', 'power-supply', 'projector', 'cctv', 'pen', 'accessories'
  );

commit;
