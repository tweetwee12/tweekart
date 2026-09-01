-- 048_category_taxonomy.sql
-- Admin category management: sub-categories + a category image, on the real
-- `categories` table (the one products.category_id, category_attributes, and
-- the commission dashboard all already key off) — not the separate CMS
-- taxonomy JSON that only drives the /categories mobile browse page's tiles.
--
-- parent_id null = a top-level category. A sub-category is just another row
-- with parent_id set; it gets its own commission_pct, its own attributes, and
-- products can be assigned directly to it via products.category_id exactly
-- like today. Nesting is capped at one level deep by application code (admin
-- UI), not by a DB constraint — keeping the model simple.
--
-- ON DELETE RESTRICT: a category with sub-categories can't be dropped until
-- they're deleted/reassigned first, so admin can't silently orphan a branch.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS.

begin;

alter table categories add column if not exists parent_id uuid references categories(id) on delete restrict;
alter table categories add column if not exists image_url text;

create index if not exists idx_categories_parent on categories (parent_id);

commit;
