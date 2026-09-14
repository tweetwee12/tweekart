-- 055_unify_category_taxonomy.sql
-- Make the real `categories` table the single source of truth for the
-- storefront /categories page, so every sub-category sits under its main
-- category exactly as admin Category Management shows it.
--
-- Until now there were two parallel taxonomies: this table (flat, except the
-- Electronics branch from 052/053) and a hand-curated CMS JSON blob that alone
-- drove the /categories tiles. They held the same categories in different
-- shapes, so a sub-category an admin added never appeared on the page.
--
-- This migration reshapes the table to match what the page already renders:
--   * adds `position` so the curated on-screen order survives (the table only
--     had alphabetical ordering);
--   * creates the 8 main categories that existed only in the CMS blob;
--   * files all 45 still-flat categories under the right main.
--
-- After this, top-level rows ARE the main categories: 9 taxonomy mains plus
-- the admin-made Digital and Tree.
--
-- products.category_id is never touched — this only moves rows in the tree, so
-- commissions, attributes and every product listing are unaffected.
--
-- Idempotent: re-parenting is guarded on `parent_id is null`, so a category an
-- admin has since moved deliberately stays where they put it.

begin;

alter table categories add column if not exists position integer not null default 0;

-- 1. The 8 mains that had no row of their own. `icon` values are lucide export
--    names, copied from DEFAULT_TAXONOMY so the tiles look unchanged.
insert into categories (slug, name, icon) values
  ('mobile-accessories', 'Mobile & Accessories',        'Smartphone'),
  ('tv-appliances',      'TVs & Large Appliances',      'Tv'),
  ('home-furniture',     'Home & Furniture',            'Sofa'),
  ('fashion-lifestyle',  'Fashion & Lifestyle',         'Shirt'),
  ('groceries',          'Groceries & Daily Essentials','ShoppingBasket'),
  ('baby-kids-toys',     'Baby, Kids & Toys',           'Baby'),
  ('books-media',        'Books, CDs & DVDs',           'BookOpen'),
  ('pet-supplies',       'Pet Supplies',                'PawPrint')
on conflict (slug) do nothing;

-- 2. Main-category order on the page. Digital and Tree follow the nine.
with main_order (slug, pos) as (values
  ('mobile-accessories', 0), ('electronics', 1), ('tv-appliances', 2),
  ('home-furniture', 3), ('fashion-lifestyle', 4), ('groceries', 5),
  ('baby-kids-toys', 6), ('books-media', 7), ('pet-supplies', 8),
  ('digital', 9), ('tree', 10)
)
update categories c set position = m.pos
from main_order m where c.slug = m.slug;

-- 3. Every sub-category: which main it belongs to, and its tile order.
with sub_map (slug, parent_slug, pos) as (values
  ('smartphones','mobile-accessories',0), ('cases-covers','mobile-accessories',1),
  ('power-charging','mobile-accessories',2), ('screen-protectors','mobile-accessories',3),
  ('audio-wearables','mobile-accessories',4), ('mounts-holders','mobile-accessories',5),

  ('laptops','electronics',0), ('monitor','electronics',1), ('graphics-card','electronics',2),
  ('keyboard-mouse','electronics',3), ('cabinet','electronics',4), ('printer-scanner','electronics',5),
  ('speaker-headphone','electronics',6), ('motherboard','electronics',7), ('ram','electronics',8),
  ('hdd-ssd','electronics',9), ('power-supply','electronics',10), ('projector','electronics',11),
  ('cctv','electronics',12), ('pen','electronics',13), ('accessories','electronics',14),

  ('televisions','tv-appliances',0), ('refrigerators','tv-appliances',1),
  ('washing-machines','tv-appliances',2), ('air-conditioners','tv-appliances',3),
  ('kitchen-heavy-appliances','tv-appliances',4),

  ('furniture','home-furniture',0), ('home-decor','home-furniture',1),
  ('bedding-linens','home-furniture',2), ('kitchen-dining','home-furniture',3),
  ('lighting','home-furniture',4), ('home-improvement','home-furniture',5),

  ('mens-apparel','fashion-lifestyle',0), ('womens-apparel','fashion-lifestyle',1),
  ('footwear','fashion-lifestyle',2), ('beauty-grooming','fashion-lifestyle',3),
  ('fashion-accessories','fashion-lifestyle',4), ('luggage-bags','fashion-lifestyle',5),

  ('fresh-produce','groceries',0), ('staples-pantry','groceries',1),
  ('snacks-packaged','groceries',2), ('beverages','groceries',3),
  ('household-supplies','groceries',4), ('personal-care','groceries',5),

  ('baby-care','baby-kids-toys',0), ('kids-fashion','baby-kids-toys',1),
  ('toys-games','baby-kids-toys',2), ('educational-toys','baby-kids-toys',3),
  ('baby-gear','baby-kids-toys',4),

  ('fiction-literature','books-media',0), ('non-fiction','books-media',1),
  ('academic-education','books-media',2), ('childrens-books','books-media',3),
  ('music-cds-vinyl','books-media',4), ('movies-tv','books-media',5),

  ('dog-supplies','pet-supplies',0), ('cat-supplies','pet-supplies',1),
  ('fish-aquatic','pet-supplies',2), ('small-pet-supplies','pet-supplies',3),
  ('pet-grooming-health','pet-supplies',4)
)
update categories c
set parent_id = coalesce(c.parent_id, p.id),
    position  = s.pos
from sub_map s
join categories p on p.slug = s.parent_slug
where c.slug = s.slug;

commit;
