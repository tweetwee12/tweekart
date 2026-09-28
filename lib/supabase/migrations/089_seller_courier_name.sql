-- 089_seller_courier_name.sql
--
-- An English name to register a seller's pickup address under with Ekart.
--
-- Ekart's address has no name field: the alias is the only label its dashboard
-- shows, and it is built from the business name in English letters and digits.
-- A business name in another script (TK062 is "কারুকার্য") comes out empty and
-- the alias falls back to the bare seller code. This column is the override —
-- used only for the Ekart alias; the business name stays as it is on the
-- storefront, invoices and GST records. Null = use the business name.

alter table sellers
  add column if not exists courier_name text
    check (courier_name is null or courier_name ~ '^[A-Za-z0-9][A-Za-z0-9 &.,''-]{0,59}$');

comment on column sellers.courier_name is
  'English name for the Ekart pickup alias (089). Null = derive from business_name.';

-- TK062 was registered by hand as Karukarjo-TK062-… on 2026-09-28.
update sellers set courier_name = 'Karukarjo' where seller_code = 'TK062' and courier_name is null;
