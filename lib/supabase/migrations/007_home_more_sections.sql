-- More homepage sections — Flipkart/Amazon-style additions.
--
-- Uses only the existing 8 CmsRenderer kinds (no code changes), so this is
-- a pure seed. Each section has a unique `slot` name; re-running this file
-- is a no-op for slots that already exist.
--
-- Positions start at 90 to sit at the bottom of the existing home stack.
-- If you want them higher up, edit the position numbers and re-run.

insert into cms_sections (surface, slot, kind, payload, position, active)
select * from (values
  -- 1) Lightning Deals — short-fuse flash sale ribbon
  ('home', 'home_lightning_deals_v2', 'flash_sale',
   jsonb_build_object(
     'eyebrow',       'Hurry, going fast',
     'title',         'Lightning deals',
     'view_all_href', '/products?sort=discount',
     'end_date',      (now() + interval '4 hours')::text
   ),
   90, true),

  -- 2) New arrivals row
  ('home', 'home_new_arrivals_v2', 'product_row',
   jsonb_build_object(
     'eyebrow',       'Just landed',
     'title',         'New arrivals',
     'view_all_href', '/products?sort=new',
     'tag',           'new-arrivals'
   ),
   91, true),

  -- 3) Refurbished picks row
  ('home', 'home_refurb_picks_v2', 'product_row',
   jsonb_build_object(
     'eyebrow',       'Pre-loved, like-new',
     'title',         'Refurbished picks',
     'view_all_href', '/products?condition=refurbished',
     'tag',           'refurbished'
   ),
   92, true),

  -- 4) Dual promo banner (replace image_url with your own R2 assets)
  ('home', 'home_dual_promo_v2', 'dual_banner',
   jsonb_build_object(
     'banners', jsonb_build_array(
       jsonb_build_object(
         'image_url', 'https://pub-2cc19f94c700468a8762bb9a6ec9c1e8.r2.dev/seed/banner-audio.jpg',
         'href',      '/products?category=audio',
         'alt',       'Audio gear up to 40% off'
       ),
       jsonb_build_object(
         'image_url', 'https://pub-2cc19f94c700468a8762bb9a6ec9c1e8.r2.dev/seed/banner-laptops.jpg',
         'href',      '/products?category=laptops',
         'alt',       'Laptops starting from ₹29,999'
       )
     )
   ),
   93, true),

  -- 5) Top brands strip
  ('home', 'home_top_brands_v2', 'brand_spotlight',
   jsonb_build_object(
     'title',  'Top brands you trust',
     'brands', jsonb_build_array(
       jsonb_build_object('name', 'Apple',     'logo_url', 'https://cdn.simpleicons.org/apple/0E2131',     'href', '/products?brand=apple'),
       jsonb_build_object('name', 'Samsung',   'logo_url', 'https://cdn.simpleicons.org/samsung/1428A0',   'href', '/products?brand=samsung'),
       jsonb_build_object('name', 'Sony',      'logo_url', 'https://cdn.simpleicons.org/sony/0E2131',      'href', '/products?brand=sony'),
       jsonb_build_object('name', 'JBL',       'logo_url', 'https://cdn.simpleicons.org/jbl/F47A20',       'href', '/products?brand=jbl'),
       jsonb_build_object('name', 'Boat',      'logo_url', 'https://cdn.simpleicons.org/boat/D31B19',      'href', '/products?brand=boat'),
       jsonb_build_object('name', 'Xiaomi',    'logo_url', 'https://cdn.simpleicons.org/xiaomi/FF6900',    'href', '/products?brand=xiaomi')
     )
   ),
   94, true),

  -- 6) Customer testimonials (Flipkart "Real reviews from real buyers")
  ('home', 'home_testimonials_v2', 'testimonials',
   jsonb_build_object(
     'title', 'What buyers are saying',
     'items', jsonb_build_array(
       jsonb_build_object(
         'quote',  'Refurbished MacBook felt brand new. Delivered in 3 days, packaging was solid.',
         'author', 'Priya Iyer',
         'role',   'Verified buyer · Bengaluru',
         'rating', 5
       ),
       jsonb_build_object(
         'quote',  'COD worked smoothly. Returned a defective set and refund landed in 4 days.',
         'author', 'Rahul Mehta',
         'role',   'Verified buyer · Pune',
         'rating', 5
       ),
       jsonb_build_object(
         'quote',  'B2B pricing saved us ~18% on our office order. Account manager was helpful.',
         'author', 'Anjali Sharma',
         'role',   'Procurement · Delhi NCR',
         'rating', 5
       )
     )
   ),
   95, true),

  -- 7) Service highlights — bottom-of-page trust bar
  ('home', 'home_service_bar_v2', 'service_highlights',
   jsonb_build_object(
     'items', jsonb_build_array(
       jsonb_build_object('icon', 'Truck',       'title', 'Free delivery',        'subtitle', 'On orders above ₹999'),
       jsonb_build_object('icon', 'RotateCcw',   'title', '7-day easy returns',   'subtitle', 'No questions asked'),
       jsonb_build_object('icon', 'ShieldCheck', 'title', 'Buyer protection',     'subtitle', 'Refund if it''s not right'),
       jsonb_build_object('icon', 'Banknote',    'title', 'COD available',        'subtitle', 'Pay when it arrives')
     )
   ),
   96, true)
) as v(surface, slot, kind, payload, position, active)
where not exists (
  select 1 from cms_sections cs
  where cs.surface = v.surface and cs.slot = v.slot
);
