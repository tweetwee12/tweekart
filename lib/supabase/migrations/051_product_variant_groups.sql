-- Variant groups: a family of SEPARATE product listings that are the same
-- item in a different colour/finish, linked so each one's PDP can offer the
-- others as a "Similar Products" strip.
--
-- This is deliberately NOT the same thing as product_variants (migration
-- 046). The two coexist and answer different questions:
--
--   product_variants  — one listing, one slug, one review thread. The buyer
--                       picks Size/Color in place and the price/stock/image
--                       swap on the same page. Wired into cart, checkout and
--                       the stock ledger.
--   variant_group_id  — N listings, N slugs, N review threads, N prices,
--                       independently approved and independently in/out of
--                       stock. Navigating between them is a page change.
--
-- Colour usually wants the second (each colour photographs differently and
-- earns its own search listing); size wants the first. Nothing in checkout
-- changes here — a group member is an ordinary product in every code path
-- except the strip that links them.
--
-- Both columns are nullable and default null: a product with no group is a
-- standalone listing, which is nearly all of them today.

-- Shared id across every member of one family. Null = standalone product.
-- Not a foreign key to a `variant_groups` table on purpose: the group has no
-- attributes of its own beyond its membership, so a lookup table would add a
-- join and a delete-cascade hazard for nothing. The group exists exactly as
-- long as two or more products share the id.
alter table products add column if not exists variant_group_id uuid;

-- What distinguishes this member from its siblings, e.g. 'Grey', 'Red',
-- 'Rose Gold'. Free text rather than a curated list (unlike
-- category_attributes.values) because it labels one specific listing and is
-- never matched or aggregated across products — it is display copy for the
-- swatch and its accessible name.
alter table products add column if not exists variant_label text;

-- Partial: the overwhelming majority of rows are null, and the only query
-- shape is "every sibling of this group", run once per PDP render.
create index if not exists idx_products_variant_group
  on products (variant_group_id)
  where variant_group_id is not null;

-- The 5-per-group cap is enforced in application code
-- (MAX_VARIANT_GROUP_SIZE / addSellerProductVariation), matching how 050
-- handles the PAN requirement: the constraint is a product rule, and keeping
-- it in TS leaves admin free to repair or merge a group by hand without
-- fighting a trigger. The window for a race is one seller double-clicking
-- Add variation, and the failure mode is a group of 6 — not corruption.
