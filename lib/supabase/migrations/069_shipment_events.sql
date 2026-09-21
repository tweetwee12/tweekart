-- Every tracking update of a courier booking, not just the latest one.
--
-- order_shipments.tracking_status keeps only the newest status, so nobody —
-- customer, seller or admin — could see where a parcel had been. Ekart gives
-- the full history two ways: each `track_updated` webhook push is one event,
-- and GET /api/v1/track/{id} returns track.details[] (every update so far).
-- Both land here, deduplicated on (shipment, status, time), so a push and a
-- later sync of the same scan store it once.
--
-- source: 'ekart' for Ekart's own events; 'app' for what happened on our side
-- (booked, booking cancelled), so the timeline starts at the booking.
--
-- Service-role only, like every table since 066: the pages read it on the
-- server and show each viewer only their own parcels.

create table if not exists shipment_events (
  id bigint generated always as identity primary key,
  shipment_id uuid not null references order_shipments(id) on delete cascade,
  order_id uuid not null references orders(id) on delete cascade,
  seller_id uuid not null,
  status text not null,
  description text,
  location text,
  event_at timestamptz not null,
  source text not null check (source in ('ekart', 'app')),
  created_at timestamptz not null default now(),
  constraint shipment_events_unique unique (shipment_id, status, event_at)
);

create index if not exists shipment_events_order_idx on shipment_events (order_id, event_at desc);

comment on table shipment_events is
  'Courier tracking history per booking (migration 069): Ekart webhook pushes and track-API details, plus app events. Deduplicated on (shipment_id, status, event_at).';

alter table shipment_events enable row level security;
revoke all on shipment_events from anon, authenticated;
revoke all on sequence shipment_events_id_seq from anon, authenticated;
