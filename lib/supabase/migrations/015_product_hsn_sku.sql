-- Product HSN code + SKU.
--
-- Adds two optional product identifiers captured at upload time:
--   * hsn_code — Harmonized System of Nomenclature code used for GST. Surfaced
--     per line on the B2B tax invoice (read live by product_id at render time;
--     not snapshotted into b2b_order_items, since HSN is a stable product
--     classification and live-read also fixes historical orders).
--   * sku — seller-facing Stock Keeping Unit for inventory. Internal only;
--     shown on the seller + admin product views, never on the tax invoice.
--
-- Both are nullable text — existing rows stay valid and uploads don't require
-- them. The app validates HSN as 4–8 digits only when a value is supplied.
--
-- Idempotent. Run once. Migrations are NOT auto-applied — apply manually via
-- the Supabase CLI or the _dbtools runner before the matching app code ships.

alter table products
  add column if not exists hsn_code text,
  add column if not exists sku text;
