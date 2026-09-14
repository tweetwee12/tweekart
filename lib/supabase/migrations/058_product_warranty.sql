-- 058_product_warranty.sql
-- How long a listing is covered for, in whole months.
--
-- Why months and not text: "1 yr", "12 months", "one year" and "1year" are the
-- same promise typed four ways, and a string can't be compared, filtered or
-- rendered consistently. The seller picks from a ladder (lib/warranty.ts) and
-- the number is what we store; every label a buyer reads is derived from it.
--
-- Collected only for electronics and appliances — the goods nobody buys
-- without knowing the cover — so the column is nullable with no default and
-- three distinct states:
--
--   null : never asked. Every listing predating this migration, and every
--          listing outside those categories (a kurta has no warranty to state).
--   0    : asked and answered "No warranty". A real answer, deliberately
--          given, and the honest one for an unbranded charger.
--   > 0  : months of cover.
--
-- The distinction matters on the product page: null renders nothing at all,
-- while 0 renders "No warranty". Collapsing them would either invent a promise
-- or accuse an old listing of offering none.
--
-- The cap mirrors MAX_WARRANTY_MONTHS: 120 months covers the longest real term
-- on the platform (compressor and panel warranties run 5–10 years) and refuses
-- a 1200-month typo at the database too.

alter table products add column if not exists warranty_months integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'products_warranty_months_check'
  ) then
    alter table products add constraint products_warranty_months_check
      check (warranty_months is null or (warranty_months >= 0 and warranty_months <= 120));
  end if;
end $$;

comment on column products.warranty_months is
  'Months of warranty cover. null = never stated (pre-058 listing, or a category that is not asked); 0 = explicitly no warranty. See lib/warranty.ts.';

-- No index: read per-listing (form load, product page), never filtered or
-- aggregated across products.
