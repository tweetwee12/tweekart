-- 088_shipment_booking_failures.sql
--
-- Booking attempts that stopped before a courier booking was ever claimed:
-- a seller pressed "Ready to ship" and our own checks refused it (no package
-- size, incomplete delivery address, Ekart does not serve the route, no
-- pickup address, ...). Those never wrote an order_shipments row, so the
-- admin order page could not show why a parcel was stuck. Attempts Ekart
-- itself refused are already kept on order_shipments (status 'cancelled',
-- reason in last_error) and are not duplicated here.
--
-- A log, append-only. Service-role only (066).

create table if not exists shipment_booking_failures (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null,
  seller_id   uuid not null,
  actor_id    uuid,
  reason      text not null,
  message     text not null,
  created_at  timestamptz not null default now()
);

create index if not exists idx_shipment_booking_failures_order
  on shipment_booking_failures (order_id, created_at desc);

alter table shipment_booking_failures enable row level security;
revoke all on shipment_booking_failures from anon, authenticated;
