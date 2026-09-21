-- Booking seller consignments with Shiprocket.
--
-- Until now the app only asked Shiprocket what a shipment would cost (063/064).
-- This adds what booking one needs: a link from each seller to the pickup
-- location registered on the Shiprocket account, and a record of every
-- consignment booked against an order.
--
-- One ORDER can be several consignments — one per seller, each leaving its own
-- pickup address in its own box (see 064). So a booking belongs to the pair
-- (order, seller), never to the order alone.

-- The nickname Shiprocket knows this seller's pickup address by. Null until the
-- first booking registers it (or an admin links one made in the Shiprocket
-- dashboard). Cleared when the pickup address changes: Shiprocket has no API to
-- edit an address, so a changed one is registered again under a new name.
alter table sellers add column if not exists shiprocket_pickup_location text;
alter table sellers add column if not exists shiprocket_pickup_synced_at timestamptz;

comment on column sellers.shiprocket_pickup_location is
  'Shiprocket pickup-location nickname for pickup_* (migration 065). Null means not registered yet; cleared whenever pickup_* changes.';

create table if not exists order_shipments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  seller_id uuid not null,
  -- 1 for the first booking of this consignment, 2 after one cancel, ... Feeds
  -- channel_order_id, which Shiprocket requires to be unique on the account.
  attempt int not null default 1 check (attempt >= 1),
  -- creating          slot claimed, Shiprocket not called yet (or the call died)
  -- created           Shiprocket order + shipment exist, no courier yet
  -- awb_assigned      courier assigned, wallet charged
  -- pickup_scheduled  courier asked to collect
  -- cancelled         cancelled on Shiprocket (or an abandoned 'creating' slot)
  status text not null default 'creating'
    check (status in ('creating', 'created', 'awb_assigned', 'pickup_scheduled', 'cancelled')),
  channel_order_id text not null,
  pickup_location text not null,
  payment_mode text not null check (payment_mode in ('COD', 'Prepaid')),
  -- What the courier collects at the door for THIS box (COD), or what was paid
  -- for it (prepaid). Whole rupees, like every other amount on orders.
  collectable_amount int not null check (collectable_amount >= 0),
  weight_kg numeric,
  length_cm numeric,
  width_cm numeric,
  height_cm numeric,
  shiprocket_order_id text,
  shiprocket_shipment_id text,
  awb_code text,
  courier_company_id int,
  courier_name text,
  pickup_scheduled_date text,
  label_url text,
  -- Shiprocket's own words from the last step that failed, shown to the seller.
  last_error text,
  booked_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz
);

-- At most one live consignment per (order, seller). Claiming this slot BEFORE
-- calling Shiprocket is what stops a double click booking two couriers.
create unique index if not exists order_shipments_one_live
  on order_shipments (order_id, seller_id)
  where status <> 'cancelled';

create unique index if not exists order_shipments_channel_order_id
  on order_shipments (channel_order_id);

create index if not exists idx_order_shipments_order on order_shipments (order_id);

-- Server-only table. The app reads and writes it with the service role, after
-- requireSeller()/requireAdmin(); no client role gets any access. (This is the
-- model the RLS lockdown moves every table to.)
alter table order_shipments enable row level security;
revoke all on order_shipments from anon, authenticated;
