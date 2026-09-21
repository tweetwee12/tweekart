-- Ekart Elite as the courier (replacing Shiprocket, decided 2026-09-18).
--
-- Additive only. The Shiprocket columns from 065 stay for the record but are
-- no longer written: no Shiprocket booking was ever made, so there is nothing
-- to migrate, only a switch of provider.

-- The alias Ekart files a seller's pickup (and return) address under
-- (POST /api/v2/address). Registered on the seller's first booking; cleared
-- whenever pickup_* changes, so the next booking registers the new address.
alter table sellers add column if not exists ekart_pickup_alias text;
alter table sellers add column if not exists ekart_pickup_synced_at timestamptz;

comment on column sellers.ekart_pickup_alias is
  'Ekart Elite pickup/return address alias for pickup_* (migration 068). Null = not registered yet; cleared whenever pickup_* changes.';

-- Which courier a booking went through, and its own waybill. For Ekart,
-- awb_code holds the Ekart tracking id and courier_name the delivery partner
-- Ekart chose ("vendor").
alter table order_shipments add column if not exists provider text not null default 'ekart';
alter table order_shipments add column if not exists vendor_waybill text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'order_shipments_provider_check') then
    alter table order_shipments add constraint order_shipments_provider_check
      check (provider in ('ekart', 'shiprocket'));
  end if;
end $$;

-- Any booking row that predates this migration was made against Shiprocket.
update order_shipments set provider = 'shiprocket' where shiprocket_order_id is not null and provider = 'ekart';
