-- 075_tcs_and_return_attribution.sql
-- Make the GSTR-8 numbers real rather than derived, in the two places the
-- dashboard has been flagging as estimates.
--
-- 1. RETURNS ARE RECORDED PER SELLER.
--    `returns` is one row per ORDER with a single refund_amount. That made two
--    things wrong at once. On GSTR-8, returned value could not be netted off
--    the seller whose goods came back, so every net amount was overstated. And
--    in seller_payable_amount, one return on a multi-seller order held back
--    EVERY seller on it — a seller whose parcel was never touched went unpaid
--    because somebody else's did. `return_items` fixes both.
--
--    A return today means the whole order: the customer gives a reason, an
--    admin sets the refund. So a return's lines default to every line of the
--    order, apportioned by value. The table supports a partial return whenever
--    the UI grows one; nothing here assumes the whole order.
--
-- 2. TCS IS WITHHELD, NOT ESTIMATED.
--    Section 52 makes the operator collect tax on supplies made through it.
--    Nothing did. order_consignments now carries the taxable value, the rate
--    and the amount, stamped when the lines land, and seller_payable_amount
--    deducts it. THIS CHANGES WHAT SELLERS ARE PAID: 0.5% of the taxable value
--    of their supplies is withheld and remitted rather than settled to them,
--    which is what the law requires and what the seller reclaims through their
--    electronic cash ledger.
--
--    TCS is stamped from order_items rather than inside place_order because
--    that RPC already carries the variant, coupon and delivery arithmetic, and
--    a trigger on the lines catches every path that creates them — place_order,
--    place_buy_now_order, and anything added later — without touching any of it.
--
-- Both backfill. Re-running is a no-op.

begin;

-- ---------------------------------------------------------------------------
-- 1. Returns, per seller and line
-- ---------------------------------------------------------------------------

create table if not exists return_items (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null references returns(id) on delete cascade,
  order_id uuid not null references orders(id) on delete cascade,
  order_item_id uuid not null references order_items(id) on delete cascade,
  -- Denormalised from the line so the GSTR-8 query and the payout function can
  -- filter by seller without joining back through order_items every time.
  seller_id uuid not null,
  qty integer not null check (qty > 0),
  -- Whole rupees, GST-INCLUSIVE, on the same footing as order_items.line_total.
  -- The taxable value is extracted from it, never added to it.
  amount integer not null check (amount >= 0),
  created_at timestamptz not null default now(),
  constraint return_items_unique unique (return_id, order_item_id)
);

create index if not exists return_items_seller_idx on return_items (seller_id, created_at desc);
create index if not exists return_items_order_idx on return_items (order_id);

comment on table return_items is
  'Which seller''s goods a return covers, and for how much (migration 075). Defaults to every line of the order, apportioned by value, because a return is currently whole-order; the shape allows a partial return without another migration.';

alter table return_items enable row level security;
revoke all on return_items from anon, authenticated;

-- Every line of the order, apportioned by line_total. Idempotent: the unique
-- constraint means a second call adds nothing.
create or replace function return_items_fill(p_return_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_order_id uuid;
  v_refund integer;
  v_total integer;
begin
  select r.order_id, r.refund_amount into v_order_id, v_refund
    from returns r where r.id = p_return_id;
  if v_order_id is null then return; end if;

  select coalesce(sum(oi.line_total), 0) into v_total
    from order_items oi where oi.order_id = v_order_id;
  if v_total <= 0 then return; end if;

  insert into return_items (return_id, order_id, order_item_id, seller_id, qty, amount)
  select p_return_id,
         v_order_id,
         oi.id,
         oi.seller_id,
         oi.qty,
         -- Until an admin sets refund_amount the line's own value stands in;
         -- afterwards the refund is split across lines in proportion to them,
         -- so the parts always add back to what was actually refunded.
         case
           when v_refund is null then oi.line_total
           else round(v_refund::numeric * oi.line_total::numeric / v_total::numeric)::int
         end
    from order_items oi
   where oi.order_id = v_order_id
     and oi.seller_id is not null
  on conflict (return_id, order_item_id) do nothing;
end;
$function$;

-- Fill on creation, and re-apportion when the refund is finally set.
create or replace function returns_fill_items()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
  if tg_op = 'UPDATE' and new.refund_amount is distinct from old.refund_amount then
    -- The amounts are a split of refund_amount, so a changed refund invalidates
    -- them. Rebuilt rather than patched: the apportionment has to stay exact.
    delete from return_items where return_id = new.id;
  end if;
  perform return_items_fill(new.id);
  return new;
end;
$function$;

drop trigger if exists returns_fill_items on returns;
create trigger returns_fill_items
  after insert or update of refund_amount on returns
  for each row execute function returns_fill_items();

-- Backfill every return that predates this.
do $$
declare r record;
begin
  for r in select id from returns loop
    perform return_items_fill(r.id);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2. TCS on each parcel
-- ---------------------------------------------------------------------------

-- Money here is numeric(12,2), not the integer rupees used everywhere else in
-- this schema, and the exception is deliberate. At 0.5% a parcel under ~Rs 100
-- of taxable value produces less than fifty paise of tax; rounded to a rupee
-- that is zero, and rounding a tax away on every small parcel under-collects
-- systematically. GSTR-8 itself carries two decimals. The paise are kept here
-- and rounded ONCE, where a payout is actually computed.
alter table order_consignments
  add column if not exists tcs_taxable_value numeric(12, 2) not null default 0,
  add column if not exists tcs_amount numeric(12, 2) not null default 0,
  -- The rate actually applied, kept per row so a future change cannot rewrite
  -- history. 0.0050 today; 0.0100 before 10 July 2024.
  add column if not exists tcs_rate numeric(6, 4) not null default 0;

comment on column order_consignments.tcs_amount is
  'Section 52 TCS withheld from this seller''s settlement for this order (migration 075), to two decimals. See the note above the column on why this is not integer rupees. Deducted by seller_payable_amount and reported in GSTR-8. Not the seller''s GST, which is extracted from the customer price and belongs to them.';

-- Keep in sync with GST_RATE in lib/pricing.ts and the rates in lib/tcs.ts.
create or replace function order_consignment_stamp_tcs(p_order_id uuid, p_seller_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_gross      integer;
  v_taxable    numeric(12, 2);
  v_rate       numeric(6, 4);
  v_placed     timestamptz;
begin
  select coalesce(sum(oi.line_total), 0) into v_gross
    from order_items oi
   where oi.order_id = p_order_id and oi.seller_id = p_seller_id;

  select coalesce(o.placed_at, o.created_at) into v_placed from orders o where o.id = p_order_id;

  -- Notification 15/2024: 1% before 10 July 2024, 0.5% from it.
  v_rate := case when coalesce(v_placed, now()) >= timestamptz '2024-07-10 00:00:00+00'
                 then 0.0050 else 0.0100 end;

  -- Prices are GST-inclusive, so the taxable value is extracted from them.
  -- TCS is on the taxable value, never on what the customer paid.
  v_taxable := round(v_gross::numeric / 1.18, 2);

  update order_consignments
     set tcs_taxable_value = v_taxable,
         tcs_rate          = v_rate,
         tcs_amount        = round(v_taxable * v_rate, 2)
   where order_id = p_order_id and seller_id = p_seller_id;
end;
$function$;

create or replace function order_items_stamp_tcs()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
  if new.seller_id is not null then
    perform order_consignment_stamp_tcs(new.order_id, new.seller_id);
  end if;
  return new;
end;
$function$;

drop trigger if exists order_items_stamp_tcs on order_items;
create trigger order_items_stamp_tcs
  after insert or update of line_total, seller_id on order_items
  for each row execute function order_items_stamp_tcs();

-- Backfill every existing parcel.
do $$
declare c record;
begin
  for c in select order_id, seller_id from order_consignments loop
    perform order_consignment_stamp_tcs(c.order_id, c.seller_id);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. What the seller is actually paid
-- ---------------------------------------------------------------------------

-- Two changes from 067's version, both deliberate:
--   * TCS is deducted. It is withheld and remitted, not kept.
--   * A return holds back ONLY the seller whose goods came back. The old
--     order-wide exclusion punished every seller on a shared order.
create or replace function seller_payable_amount(p_seller_id uuid, p_period_start date, p_period_end date)
returns integer
language sql
stable
set search_path = public, pg_temp
as $function$
  with eligible as (
    select c.order_id, c.seller_shipping_charge, c.tcs_amount
      from order_consignments c
      join orders o on o.id = c.order_id
     where c.seller_id = p_seller_id
       and c.status = 'delivered'
       and o.status = 'delivered'
       and o.delivered_at is not null
       and o.delivered_at + interval '7 days' < now()
       and o.placed_at::date >= p_period_start
       and o.placed_at::date <= p_period_end
       and not exists (
         select 1
           from return_items ri
           join returns r on r.id = ri.return_id
          where ri.order_id = o.id
            and ri.seller_id = p_seller_id
            and r.status <> 'rejected'
       )
  )
  select greatest(
    0,
    coalesce((
      select sum(oi.net_to_seller)
        from order_items oi
        join eligible e on e.order_id = oi.order_id
       where oi.seller_id = p_seller_id
    ), 0)
    - coalesce((select sum(seller_shipping_charge) from eligible), 0)
    - round(coalesce((select sum(tcs_amount) from eligible), 0))
  )::int;
$function$;

commit;
