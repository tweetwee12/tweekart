-- Catalog templates for seller listings.
--
-- A "catalog template" is simply an approved product flagged for reuse: sellers
-- can pick it to pre-fill a NEW, separate listing (their own price/stock/SKU).
-- Promoting does not copy anything — the template IS the product, so its
-- name/HSN/images stay accurate. The seller's listing is a one-time copy taken
-- at pick-time, never a live link.
--
-- Approval is unchanged: every new seller listing still starts `pending`.
--
-- Idempotent. Run once. Migrations are NOT auto-applied — apply via the
-- _dbtools runner or Supabase CLI before the matching app code ships.

alter table products
  add column if not exists is_catalog_template boolean not null default false,
  add column if not exists catalog_promoted_at timestamptz;

create index if not exists idx_products_catalog
  on products (is_catalog_template, name)
  where is_catalog_template = true;
