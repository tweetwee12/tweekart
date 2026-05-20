-- 013_seed_products_b2c_available.sql
-- The b2c/b2b channel split (migration 009) left the original seed products
-- flagged b2c_available=false, so they vanished from the customer storefront
-- (features/products/queries.ts filters .eq("b2c_available", true)) and the
-- homepage product rows rendered nearly empty. Make the seed catalog available
-- on the B2C storefront again. Idempotent — re-running is a no-op.

update products
set b2c_available = true
where slug in (
  'galaxy-s23-refurb',
  'pixel-buds-pro',
  'macbook-air-m2',
  'dell-xps-13'
)
and b2c_available is distinct from true;
