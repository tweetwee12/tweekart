-- Per-seller pickup location — where a seller's parcels are actually collected.
--
-- Tweekart is a marketplace, not a warehouse. Courier rate, ETA and even
-- serviceability all depend on the ORIGIN pincode, and every seller has a
-- different one. Quoting every shipment from a single SHIPROCKET_PICKUP_PINCODE
-- (the pre-063 arrangement) produced an answer that was correct only for
-- whichever seller happened to sit at that pincode, and quietly wrong for the
-- other 102.
--
-- The data already existed: every seller supplies a pickup address when they
-- apply, and it has sat unused in seller_applications.pickup_address. This
-- migration promotes it onto `sellers`, where it belongs.
--
-- Why copy rather than read through a join: seller_applications is a historical
-- record of what someone claimed on the day they applied. `sellers` is the live
-- operational row. A seller who moves warehouse must be able to change where
-- their parcels are collected WITHOUT rewriting their application — and an
-- admin correcting a typo shouldn't be editing an audit trail to do it.

alter table sellers add column if not exists pickup_pincode text;
alter table sellers add column if not exists pickup_city text;
alter table sellers add column if not exists pickup_state text;
alter table sellers add column if not exists pickup_line1 text;

-- Indian PIN codes: 6 digits, first digit 1-9. Null is allowed (a seller row
-- created outside the application flow), and the quoting layer falls back to
-- the platform default when it finds one.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sellers_pickup_pincode_check') then
    alter table sellers add constraint sellers_pickup_pincode_check
      check (pickup_pincode is null or pickup_pincode ~ '^[1-9][0-9]{5}$');
  end if;
end $$;

-- Backfill from the application. Only rows whose stored pincode is actually a
-- valid PIN are copied: the column has a check constraint, and a malformed
-- value from a free-text form would abort the whole migration. Those sellers
-- keep a null and fall back, which is visible and fixable, rather than blocking
-- every other seller from being wired up.
update sellers s
set pickup_pincode = sa.pickup_address->>'pincode',
    pickup_city    = nullif(trim(sa.pickup_address->>'city'), ''),
    pickup_state   = nullif(trim(sa.pickup_address->>'state'), ''),
    pickup_line1   = nullif(trim(sa.pickup_address->>'line1'), '')
from seller_applications sa
where sa.user_id = s.user_id
  and s.pickup_pincode is null
  and sa.pickup_address->>'pincode' ~ '^[1-9][0-9]{5}$';

comment on column sellers.pickup_pincode is
  'Origin pincode for courier quotes and shipment creation. Backfilled from seller_applications.pickup_address (migration 064); editable independently thereafter.';

-- The quoting layer looks sellers up by id, so no index is needed on the
-- pincode itself. This one serves the operational question "which sellers still
-- have no pickup location", which is the report an admin chases.
create index if not exists idx_sellers_missing_pickup
  on sellers (user_id)
  where pickup_pincode is null;
