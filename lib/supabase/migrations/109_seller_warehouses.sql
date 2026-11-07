-- 109_seller_warehouses.sql
--
-- More than one place a seller ships from.
--
-- Until now a seller had exactly one pickup address: sellers.pickup_* (064),
-- filed with Ekart under sellers.ekart_pickup_alias (068). A seller with a
-- second godown could not send a parcel from it. This adds warehouses, and the
-- seller chooses "Ship from" when booking a parcel's courier (the owner's
-- decision, 2026-11-08). Checkout still quotes delivery from the MAIN
-- warehouse: every warehouse is in one state, so the price is close, and a
-- parcel stays one parcel per seller — invoices, TCS and payouts are untouched.
--
-- One state, by law: a GSTIN is per state, so every warehouse of a seller with
-- a GSTIN must be in that state (an "additional place of business" on that
-- registration); one in another state needs a separate registration there —
-- on Tweekart, a separate seller account. A seller with no GSTIN may supply
-- only within their own state anyway. The app enforces it on every save
-- (features/shipping/warehouses.ts), as it already does for the pickup address.
--
-- THE OLD COLUMNS STAY, AS A MIRROR OF THE MAIN WAREHOUSE. Some twenty-five
-- places read sellers.pickup_* (quotes, labels, supply scope, the GST register
-- flags, the supplier block on invoices). Rather than move all of them, the
-- main warehouse and those columns are kept equal by two triggers below, each
-- way, guarded by pg_trigger_depth() so one write cannot echo back. Changing
-- the main warehouse — or which warehouse is main — changes them too.
--
-- Each warehouse has its own Ekart pickup alias, registered the first time a
-- parcel is booked from it. The main warehouse is backfilled with the seller's
-- existing alias, never re-registered: a second registration mints a second
-- alias for the same doorstep and strands parcels booked against the first.
--
-- Service-role only, like every table since 066: RLS on, no client grants.

begin;

create table if not exists seller_warehouses (
  id                      uuid primary key default gen_random_uuid(),
  seller_id               uuid not null,
  label                   text not null check (length(btrim(label)) between 1 and 40),
  line1                   text not null check (length(btrim(line1)) >= 1),
  city                    text not null check (length(btrim(city)) >= 1),
  -- From the pincode, never typed (lib/address-state.ts), like every address.
  state                   text not null check (length(btrim(state)) >= 1),
  pincode                 text not null check (pincode ~ '^[1-9][0-9]{5}$'),
  is_default              boolean not null default false,
  -- Removed warehouses are kept (a parcel may name one), just not offered.
  active                  boolean not null default true,
  ekart_pickup_alias      text,
  ekart_pickup_synced_at  timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  -- The main warehouse cannot be removed; make another one main first.
  constraint seller_warehouses_default_is_active check (not is_default or active)
);

-- At most one main warehouse per seller.
create unique index if not exists seller_warehouses_one_default
  on seller_warehouses (seller_id) where is_default;
create index if not exists seller_warehouses_seller_idx on seller_warehouses (seller_id, active);

comment on table seller_warehouses is
  'Places a seller ships from — migration 109. The is_default row is mirrored to sellers.pickup_* and ekart_pickup_alias by triggers.';

alter table seller_warehouses enable row level security;
revoke all on seller_warehouses from anon, authenticated;

-- Which warehouse a parcel was booked from (null: before 109, or the main
-- one at a time nobody recorded it).
alter table order_consignments
  add column if not exists warehouse_id uuid references seller_warehouses (id);

-- Backfill: every seller with a complete pickup address gets it as their main
-- warehouse, keeping its Ekart alias. Sellers with none get nothing (their
-- first pickup address will create it, through the trigger below).
insert into seller_warehouses (seller_id, label, line1, city, state, pincode, is_default, ekart_pickup_alias, ekart_pickup_synced_at)
select s.user_id, 'Main warehouse', btrim(s.pickup_line1), btrim(s.pickup_city), btrim(s.pickup_state), btrim(s.pickup_pincode),
       true, s.ekart_pickup_alias, s.ekart_pickup_synced_at
  from sellers s
 where nullif(btrim(s.pickup_line1), '') is not null
   and nullif(btrim(s.pickup_city), '') is not null
   and nullif(btrim(s.pickup_state), '') is not null
   and btrim(coalesce(s.pickup_pincode, '')) ~ '^[1-9][0-9]{5}$'
   and not exists (select 1 from seller_warehouses w where w.seller_id = s.user_id);

-- sellers.pickup_* → the main warehouse ---------------------------------------
-- Every existing writer of the pickup address (the seller's own card, the admin
-- edit, application approval) keeps working and keeps the main warehouse equal.
create or replace function sellers_pickup_to_warehouse()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
  if pg_trigger_depth() > 1 then return new; end if;
  if nullif(btrim(new.pickup_line1), '') is null or nullif(btrim(new.pickup_city), '') is null
     or nullif(btrim(new.pickup_state), '') is null or btrim(coalesce(new.pickup_pincode, '')) !~ '^[1-9][0-9]{5}$' then
    return new;  -- an incomplete address is not a warehouse
  end if;
  update seller_warehouses
     set line1 = btrim(new.pickup_line1), city = btrim(new.pickup_city), state = btrim(new.pickup_state),
         pincode = btrim(new.pickup_pincode), ekart_pickup_alias = new.ekart_pickup_alias,
         ekart_pickup_synced_at = new.ekart_pickup_synced_at, updated_at = now()
   where seller_id = new.user_id and is_default;
  if not found then
    insert into seller_warehouses (seller_id, label, line1, city, state, pincode, is_default, ekart_pickup_alias, ekart_pickup_synced_at)
    values (new.user_id, 'Main warehouse', btrim(new.pickup_line1), btrim(new.pickup_city), btrim(new.pickup_state),
            btrim(new.pickup_pincode), true, new.ekart_pickup_alias, new.ekart_pickup_synced_at);
  end if;
  return new;
end
$function$;

drop trigger if exists sellers_pickup_to_warehouse on sellers;
create trigger sellers_pickup_to_warehouse
  after insert or update of pickup_line1, pickup_city, pickup_state, pickup_pincode, ekart_pickup_alias on sellers
  for each row execute function sellers_pickup_to_warehouse();

-- The main warehouse → sellers.pickup_* ---------------------------------------
create or replace function seller_warehouse_to_pickup()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
  if pg_trigger_depth() > 1 then return new; end if;
  if new.is_default then
    update sellers
       set pickup_line1 = new.line1, pickup_city = new.city, pickup_state = new.state, pickup_pincode = new.pincode,
           ekart_pickup_alias = new.ekart_pickup_alias, ekart_pickup_synced_at = new.ekart_pickup_synced_at
     where user_id = new.seller_id
       and (pickup_line1, pickup_city, pickup_state, pickup_pincode, ekart_pickup_alias)
           is distinct from (new.line1, new.city, new.state, new.pincode, new.ekart_pickup_alias);
  end if;
  return new;
end
$function$;

drop trigger if exists seller_warehouse_to_pickup on seller_warehouses;
create trigger seller_warehouse_to_pickup
  after insert or update on seller_warehouses
  for each row execute function seller_warehouse_to_pickup();

-- Make a warehouse the main one, atomically: the unique index allows one main
-- at a time, so the old main is cleared first, in the same transaction.
create or replace function set_main_warehouse(p_seller_id uuid, p_warehouse_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare v seller_warehouses;
begin
  select * into v from seller_warehouses where id = p_warehouse_id and seller_id = p_seller_id for update;
  if not found then return 'not_found'; end if;
  if not v.active then return 'inactive'; end if;
  if v.is_default then return 'ok'; end if;
  update seller_warehouses set is_default = false, updated_at = now() where seller_id = p_seller_id and is_default;
  update seller_warehouses set is_default = true, updated_at = now() where id = p_warehouse_id;
  return 'ok';
end
$function$;

revoke all on function sellers_pickup_to_warehouse() from public, anon, authenticated;
revoke all on function seller_warehouse_to_pickup() from public, anon, authenticated;
revoke all on function set_main_warehouse(uuid, uuid) from public, anon, authenticated;

commit;
