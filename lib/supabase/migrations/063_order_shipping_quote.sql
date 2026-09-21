-- Cached Shiprocket rate quote per order.
--
-- Why cache rather than call live: the admin orders LIST shows a delivery cost
-- per row. Quoting live would mean one Shiprocket round-trip per row on every
-- page render — twenty serial API calls behind a page load, rate-limited by
-- Shiprocket, and a blank table whenever their API is slow or down. Quoting
-- once and storing the answer makes the list a plain database read.
--
-- It is also the more correct thing to store. A quote is a fact about a moment:
-- courier rates change, and what we want to know six months from now is what
-- this shipment was quoted at when it shipped, not what an equivalent parcel
-- would cost today. `shipping_quoted_at` dates the answer so a stale quote can
-- be spotted and refreshed.
--
-- Nullable with no default: an order has no quote until one is fetched, and
-- "not quoted yet" is a different state from "quoted at zero".

-- The whole RateQuote (see lib/shiprocket.ts) as returned: recommended courier,
-- every serviceable alternative, the pincodes and the weight it was quoted for.
-- jsonb rather than columns because the courier list is the useful part and it
-- is read whole, never filtered on — and because Shiprocket adds fields to the
-- courier object regularly, which a column-per-field schema would keep chasing.
alter table orders add column if not exists shipping_quote jsonb;

-- When the quote above was fetched. Drives the "quoted N days ago" note and
-- lets a refresh decide whether it is worth re-asking.
alter table orders add column if not exists shipping_quoted_at timestamptz;

-- The parcel the quote was for, denormalised out of the jsonb so the orders
-- list can show weight without parsing the blob for every row, and so a quote
-- can be matched against the order's current contents to spot a stale one.
alter table orders add column if not exists shipping_weight_kg numeric(6,3);

-- Shiprocket's recommended courier and its total charge to us, in rupees.
-- Denormalised for the same reason: the list sorts and sums on these.
-- NOTE: distinct from orders.delivery_fee, which is what the CUSTOMER paid
-- (a flat ₹49 / free over ₹999 — see computeDelivery in lib/pricing.ts).
-- The gap between the two is the platform's delivery margin, and being able to
-- see it per order is the entire point of this migration.
alter table orders add column if not exists shipping_cost integer;
alter table orders add column if not exists shipping_courier text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_shipping_cost_check') then
    alter table orders add constraint orders_shipping_cost_check
      check (shipping_cost is null or shipping_cost >= 0);
  end if;
end $$;

comment on column orders.shipping_quote is
  'Cached Shiprocket courier/serviceability response (lib/shiprocket.ts RateQuote). Null until quoted.';
comment on column orders.shipping_cost is
  'What the recommended courier charges US, in rupees. Compare against delivery_fee (what the customer paid) for margin.';

-- Partial: the only query shape is "orders still lacking a quote", run by the
-- backfill; quoted orders are read by id.
create index if not exists idx_orders_unquoted
  on orders (placed_at desc)
  where shipping_quote is null;
