-- 021_seed_categories.sql
-- Replace the demo electronics categories (phones/laptops/audio/cameras/tablets/
-- wearables/refurbished) with the store's PC-hardware catalog: 14 categories.
-- Also repoints the homepage category strip to the new set and fixes the home
-- hero/dual-banner CTAs that linked to now-removed categories (they would
-- otherwise 404 via the /products?category= -> /category/ redirect).
--
-- The categories FK on products/catalog_products is RESTRICT, so detach the few
-- demo products that point at removed categories first (seed data only — they
-- become uncategorised, not deleted).
--
-- Idempotent: re-running converges to the same 14 categories + homepage CTAs.
-- `icon` values are lucide-react export names (rendered by CategoryCards).

begin;

-- 1. Upsert the 14 target categories.
insert into categories (slug, name, icon) values
  ('graphics-card',     'Graphics Card',     'Cpu'),
  ('printer-scanner',   'Printer/Scanner',   'Printer'),
  ('cctv',              'CCTV Product',      'Cctv'),
  ('cabinet',           'Cabinet',           'PcCase'),
  ('monitor',           'Monitor',           'Monitor'),
  ('accessories',       'Accessories',       'Cable'),
  ('keyboard-mouse',    'Keyboard / Mouse',  'Keyboard'),
  ('projector',         'Projector',         'Projector'),
  ('pen',               'Pen',               'Pen'),
  ('ram',               'RAM',               'MemoryStick'),
  ('power-supply',      'Power Supply',      'PlugZap'),
  ('hdd-ssd',           'HDD/SSD',           'HardDrive'),
  ('motherboard',       'Motherboard',       'CircuitBoard'),
  ('speaker-headphone', 'Speaker/Headphone', 'Headphones')
on conflict (slug) do update set name = excluded.name, icon = excluded.icon;

-- 2. Detach products from categories we're about to remove (FK is RESTRICT).
update products set category_id = null
  where category_id in (
    select id from categories where slug not in (
      'graphics-card','printer-scanner','cctv','cabinet','monitor','accessories',
      'keyboard-mouse','projector','pen','ram','power-supply','hdd-ssd',
      'motherboard','speaker-headphone'));

update catalog_products set category_id = null
  where category_id in (
    select id from categories where slug not in (
      'graphics-card','printer-scanner','cctv','cabinet','monitor','accessories',
      'keyboard-mouse','projector','pen','ram','power-supply','hdd-ssd',
      'motherboard','speaker-headphone'));

-- 3. Remove every category not in the target set.
delete from categories where slug not in (
  'graphics-card','printer-scanner','cctv','cabinet','monitor','accessories',
  'keyboard-mouse','projector','pen','ram','power-supply','hdd-ssd',
  'motherboard','speaker-headphone');

-- 4. Repoint the homepage category strip to the 14 new categories. No image_url
--    -> CategoryCards renders the lucide icon fallback (orange on orange-50).
update cms_sections
set payload = $json${"cards":[
  {"slug":"graphics-card","name":"Graphics Card","icon":"Cpu","href":"/category/graphics-card"},
  {"slug":"printer-scanner","name":"Printer/Scanner","icon":"Printer","href":"/category/printer-scanner"},
  {"slug":"cctv","name":"CCTV Product","icon":"Cctv","href":"/category/cctv"},
  {"slug":"cabinet","name":"Cabinet","icon":"PcCase","href":"/category/cabinet"},
  {"slug":"monitor","name":"Monitor","icon":"Monitor","href":"/category/monitor"},
  {"slug":"accessories","name":"Accessories","icon":"Cable","href":"/category/accessories"},
  {"slug":"keyboard-mouse","name":"Keyboard / Mouse","icon":"Keyboard","href":"/category/keyboard-mouse"},
  {"slug":"projector","name":"Projector","icon":"Projector","href":"/category/projector"},
  {"slug":"pen","name":"Pen","icon":"Pen","href":"/category/pen"},
  {"slug":"ram","name":"RAM","icon":"MemoryStick","href":"/category/ram"},
  {"slug":"power-supply","name":"Power Supply","icon":"PlugZap","href":"/category/power-supply"},
  {"slug":"hdd-ssd","name":"HDD/SSD","icon":"HardDrive","href":"/category/hdd-ssd"},
  {"slug":"motherboard","name":"Motherboard","icon":"CircuitBoard","href":"/category/motherboard"},
  {"slug":"speaker-headphone","name":"Speaker/Headphone","icon":"Headphones","href":"/category/speaker-headphone"}
]}$json$::jsonb
where surface = 'home' and kind = 'category_strip';

-- 5. Fix home hero + dual-banner CTAs that pointed at removed categories. The
--    kept category (accessories) moves to its clean URL; removed ones fall back
--    to /products so no homepage CTA 404s. Images/alt are left as-is (flagged
--    for redesign — they still show the old electronics imagery).
update cms_sections
set payload = jsonb_set(payload, '{slides}', (
  select jsonb_agg(
    case s->>'href'
      when '/products?category=accessories' then s || '{"href":"/category/accessories"}'::jsonb
      when '/products?category=laptops'     then s || '{"href":"/products"}'::jsonb
      when '/products?category=phones'      then s || '{"href":"/products"}'::jsonb
      else s end)
  from jsonb_array_elements(payload->'slides') s))
where surface = 'home' and kind = 'hero';

update cms_sections
set payload = jsonb_set(payload, '{banners}', (
  select jsonb_agg(
    case b->>'href'
      when '/products?category=audio'       then b || '{"href":"/products"}'::jsonb
      when '/products?category=refurbished' then b || '{"href":"/products"}'::jsonb
      else b end)
  from jsonb_array_elements(payload->'banners') b))
where surface = 'home' and kind = 'dual_banner';

commit;
