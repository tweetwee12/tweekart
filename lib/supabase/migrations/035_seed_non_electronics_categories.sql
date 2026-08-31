-- 035_seed_non_electronics_categories.sql
-- Populate the flat `categories` table (products.category_id FK target) with
-- real, sellable sub-categories for every /categories taxonomy main other
-- than Electronics (features/categories/taxonomy.ts DEFAULT_TAXONOMY). Until
-- now `categories` held only the 14 PC-hardware rows from migration 021, so
-- the product-add "Sub-category" select rendered empty for every other
-- parent (Mobile & Accessories, TVs & Large Appliances, Home & Furniture,
-- Fashion & Lifestyle, Groceries & Daily Essentials, Baby/Kids & Toys,
-- Books/CDs & DVDs, Pet Supplies).
--
-- Slugs, names and icons are copied verbatim from DEFAULT_TAXONOMY's subs so
-- ProductForm/CatalogProductForm's taxonomy-vs-`categories` intersection
-- picks them up automatically (see features/seller/components/ProductForm.tsx
-- subCategoryOptions). `icon` values are lucide-react export names.
--
-- Idempotent: re-running converges to the same rows.

begin;

insert into categories (slug, name, icon) values
  -- Mobile & Accessories
  ('smartphones',            'Smartphones',            'Smartphone'),
  ('cases-covers',           'Cases & Covers',         'Shell'),
  ('power-charging',         'Power & Charging',       'BatteryCharging'),
  ('screen-protectors',      'Screen Protectors',      'ShieldCheck'),
  ('audio-wearables',        'Audio & Wearables',      'Headphones'),
  ('mounts-holders',         'Mounts & Holders',       'TabletSmartphone'),
  -- TVs & Large Appliances
  ('televisions',            'Televisions',            'Tv'),
  ('refrigerators',          'Refrigerators',          'Refrigerator'),
  ('washing-machines',       'Washing Machines',       'WashingMachine'),
  ('air-conditioners',       'Air Conditioners',       'AirVent'),
  ('kitchen-heavy-appliances','Kitchen Heavy Appliances','Microwave'),
  -- Home & Furniture
  ('furniture',              'Furniture',              'Armchair'),
  ('home-decor',             'Home Decor',             'Lamp'),
  ('bedding-linens',         'Bedding & Linens',       'BedDouble'),
  ('kitchen-dining',         'Kitchen & Dining',       'Utensils'),
  ('lighting',               'Lighting',               'Lightbulb'),
  ('home-improvement',       'Home Improvement',       'Hammer'),
  -- Fashion & Lifestyle
  ('mens-apparel',           'Men''s Apparel',         'Shirt'),
  ('womens-apparel',         'Women''s Apparel',       'Shirt'),
  ('footwear',               'Footwear',               'Footprints'),
  ('beauty-grooming',        'Beauty & Grooming',      'Sparkles'),
  ('fashion-accessories',    'Accessories',            'Watch'),
  ('luggage-bags',           'Luggage & Bags',         'Luggage'),
  -- Groceries & Daily Essentials
  ('fresh-produce',          'Fresh Produce',          'Apple'),
  ('staples-pantry',         'Staples & Pantry',       'Wheat'),
  ('snacks-packaged',        'Snacks & Packaged Food', 'Cookie'),
  ('beverages',              'Beverages',              'CupSoda'),
  ('household-supplies',     'Household Supplies',     'SprayCan'),
  ('personal-care',          'Personal Care',          'ShowerHead'),
  -- Baby, Kids & Toys
  ('baby-care',              'Baby Care',              'Baby'),
  ('kids-fashion',           'Kids'' Fashion',         'Shirt'),
  ('toys-games',             'Toys & Games',           'ToyBrick'),
  ('educational-toys',       'Educational Toys',       'GraduationCap'),
  ('baby-gear',              'Baby Gear',              'Blocks'),
  -- Books, CDs & DVDs
  ('fiction-literature',     'Fiction & Literature',   'BookOpen'),
  ('non-fiction',            'Non-Fiction',            'BookMarked'),
  ('academic-education',     'Academic & Education',   'GraduationCap'),
  ('childrens-books',        'Children''s Books',      'BookA'),
  ('music-cds-vinyl',        'Music CDs & Vinyl',      'Disc3'),
  ('movies-tv',              'Movies & TV Shows',      'Clapperboard'),
  -- Pet Supplies
  ('dog-supplies',           'Dog Supplies',           'Dog'),
  ('cat-supplies',           'Cat Supplies',           'Cat'),
  ('fish-aquatic',           'Fish & Aquatic',         'Fish'),
  ('small-pet-supplies',     'Small Pet Supplies',     'Rabbit'),
  ('pet-grooming-health',    'Pet Grooming & Health',  'HeartPulse')
on conflict (slug) do update set name = excluded.name, icon = excluded.icon;

commit;
