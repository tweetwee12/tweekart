-- 097_sales_analytics.sql
--
-- Admin → Sales: the commercial reporting layer over orders that already
-- carry their own money. Nothing here moves money or rewrites an order.
--
-- WHAT IT READS (and does not duplicate)
--   B2C  order_items + order_financial_snapshots (083): commission per line is
--        read from the snapshot's frozen `lines`, seller earnings from its
--        `settlement`, so a rate changed tomorrow never changes yesterday.
--   B2B  b2b_order_items.commission_amount / net_to_seller (037), stamped at
--        checkout.
--   Refunds  `refunds` (094) — one row per refund, the original order untouched
--        — split onto lines through `return_items` (075) when the return names
--        them, otherwise across the order by value. Commission and seller
--        earnings on a refunded line are reversed in the same proportion.
--   Agents   agent_ledger earn / reversal entries (002).
--
-- WHAT COUNTS AS A SALE
--   B2C  placed (payment captured, or COD confirmed) and not cancelled or
--        rejected. COD stays payment_status 'pending' in the database even
--        once delivered; a delivered COD order reports as 'paid' (the courier
--        collected it).
--   B2B  payment verified or later, not cancelled. A receipt still awaiting
--        verification is an order, not yet a sale.
--   Sold-at is placed_at (B2C) / submitted_at (B2B). Refunds count against
--   the order's date, so gross − discount − refunds = net for any period.
--
-- NEW SNAPSHOTS
--   order_items.list_price       the listing's MRP per unit when it was sold
--   b2b_order_items.list_price   the retail price per unit when it was sold,
--                                so a tier discount is (list − tier) × qty
--   Stamped by trigger from the product/variant at insert. Older lines stay
--   NULL — backfilling them from today's prices is exactly the recalculation
--   this module must never do — and the UI reports them as not recorded.
--
-- Server-only, like everything since 066.

begin;

-- ---------------------------------------------------------------------------
-- 1. List price at sale
-- ---------------------------------------------------------------------------

alter table order_items add column if not exists list_price integer check (list_price is null or list_price >= 0);
alter table b2b_order_items add column if not exists list_price integer check (list_price is null or list_price >= 0);

comment on column order_items.list_price is 'MRP per unit of the listing (or its variant) at the moment of sale (097). NULL on lines sold before 097.';
comment on column b2b_order_items.list_price is 'Retail price per unit at the moment of sale, against which the tier price is the discount (097). NULL on lines sold before 097.';

create or replace function order_items_stamp_list_price()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.list_price is null and new.product_id is not null then
    select coalesce(pv.mrp, p.mrp)
      into new.list_price
      from products p
      left join product_variants pv on pv.id = new.variant_id
     where p.id = new.product_id;
  end if;
  return new;
end;
$$;

drop trigger if exists order_items_stamp_list_price on order_items;
create trigger order_items_stamp_list_price
  before insert on order_items
  for each row execute function order_items_stamp_list_price();

create or replace function b2b_order_items_stamp_list_price()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.list_price is null and new.product_id is not null then
    select coalesce(pv.price, p.price)
      into new.list_price
      from products p
      left join product_variants pv on pv.id = new.variant_id
     where p.id = new.product_id;
  end if;
  return new;
end;
$$;

drop trigger if exists b2b_order_items_stamp_list_price on b2b_order_items;
create trigger b2b_order_items_stamp_list_price
  before insert on b2b_order_items
  for each row execute function b2b_order_items_stamp_list_price();

-- ---------------------------------------------------------------------------
-- 2. Indexes for the filters the reports use
-- ---------------------------------------------------------------------------

create index if not exists idx_orders_placed_at on orders (placed_at desc) where placed_at is not null;
create index if not exists idx_orders_status on orders (status);
create index if not exists idx_orders_payment on orders (payment_status, payment_method);
create index if not exists idx_order_items_seller on order_items (seller_id);
create index if not exists idx_order_items_product on order_items (product_id);
create index if not exists idx_b2b_orders_sold_at on b2b_orders ((coalesce(submitted_at, created_at)) desc);
create index if not exists idx_b2b_orders_status on b2b_orders (status);
create index if not exists idx_b2b_order_items_order on b2b_order_items (order_id);
create index if not exists idx_b2b_order_items_seller on b2b_order_items (seller_id);
create index if not exists idx_b2b_order_items_product on b2b_order_items (product_id);
create index if not exists idx_products_category on products (category_id);
create index if not exists idx_products_brand on products (brand_id);
create index if not exists idx_refunds_return on refunds (return_id) where return_id is not null;
create index if not exists idx_agent_ledger_order on agent_ledger (related_order_id) where related_order_id is not null;
create index if not exists idx_payouts_paid on payouts (seller_id, paid_at) where status = 'paid';

-- ---------------------------------------------------------------------------
-- 3. One row per sold line, both channels
-- ---------------------------------------------------------------------------

drop function if exists admin_sales_overview(jsonb);
drop function if exists admin_sales_trend(jsonb, text);
drop function if exists admin_sales_transactions(jsonb, text, text, int, int);
drop function if exists admin_sales_sellers(jsonb, text, text, int, int);
drop function if exists admin_sales_products(jsonb, text, text, int, int);
drop function if exists admin_sales_categories(jsonb);
drop function if exists admin_sales_agents(jsonb);
drop function if exists sales_lines_filtered(jsonb);
drop function if exists sales_line_facts(timestamptz, timestamptz);
drop type if exists sales_line_fact;

create type sales_line_fact as (
  channel             text,         -- 'b2c' | 'b2b'
  order_id            uuid,
  order_no            text,
  line_id             uuid,
  sold_at             timestamptz,
  is_sale             boolean,
  order_status        text,         -- placed confirmed packed shipped delivered cancelled rejected
  payment_method      text,         -- razorpay | cod | bank_transfer
  payment_status      text,         -- pending paid failed partially_refunded refunded
  refund_status       text,         -- none | partial | full
  customer_id         uuid,
  customer_name       text,
  customer_email      text,
  customer_phone      text,
  seller_id           uuid,
  seller_name         text,
  product_id          uuid,
  product_name        text,
  sku                 text,
  category_id         uuid,
  brand_id            uuid,
  condition           text,
  qty                 integer,
  unit_price          integer,
  list_price          integer,
  tier_label          text,
  gross               numeric,      -- line_total, GST-inclusive
  discount            numeric,      -- the order's coupon discount, apportioned by value
  commission          numeric,      -- as booked at sale
  seller_earnings     numeric,      -- as booked at sale
  refund              numeric,
  refunded_qty        integer,
  commission_reversed numeric,
  earnings_reversed   numeric,
  agent_id            uuid,
  agent_reward        numeric,      -- coins credited less coins reversed, apportioned by value
  posted              boolean,      -- B2C: the parcel has posted to the seller ledger
  order_total         integer
);

create or replace function sales_line_facts(p_from timestamptz, p_to timestamptz)
returns setof sales_line_fact
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with
  b2c_o as (
    select o.id, o.order_no, o.user_id, o.placed_at as sold_at, o.status::text as raw_status,
           o.payment_method::text as pm, o.payment_status::text as ps,
           o.discount, o.total, o.address_snapshot
      from orders o
     where o.placed_at is not null
       and (p_from is null or o.placed_at >= p_from)
       and (p_to is null or o.placed_at < p_to)
  ),
  -- Money going back for goods. A cancellation refund belongs to an order that
  -- never counted as a sale, and a duplicate/late payment refund was never for
  -- merchandise, so neither reduces sales.
  b2c_refund_rows as (
    select r.order_id, r.return_id, r.amount::numeric as amount
      from refunds r
      join b2c_o o on o.id = r.order_id
     where r.status <> 'failed' and r.cause in ('return', 'admin')
    union all
    -- Returns refunded before 094 began recording refunds carry the amount.
    select rt.order_id, rt.id, rt.refund_amount::numeric
      from returns rt
      join b2c_o o on o.id = rt.order_id
     where rt.status = 'refunded' and coalesce(rt.refund_amount, 0) > 0
       and not exists (select 1 from refunds r where r.return_id = rt.id)
  ),
  b2c_order_refund as (
    select order_id, sum(amount) as amount from b2c_refund_rows group by order_id
  ),
  b2c_l as (
    select oi.id, oi.order_id, oi.product_id, oi.variant_id, oi.name, oi.condition::text as condition,
           oi.qty, oi.unit_price, oi.list_price, oi.line_total, oi.seller_id,
           oi.commission_amount, oi.net_to_seller,
           sum(oi.line_total) over (partition by oi.order_id) as o_gross,
           row_number() over (partition by oi.order_id, oi.seller_id order by oi.id) as rn
      from order_items oi
      join b2c_o o on o.id = oi.order_id
  ),
  return_totals as (
    select return_id, sum(amount)::numeric as total from return_items group by return_id
  ),
  b2c_alloc as (
    -- The return names its lines: split the refund by their returned value.
    select ri.order_item_id as line_id, r.amount * ri.amount / t.total as amount
      from b2c_refund_rows r
      join return_items ri on ri.return_id = r.return_id
      join return_totals t on t.return_id = r.return_id and t.total > 0
    union all
    -- It does not (an admin refund, or a return with no lines): by order value.
    select l.id, r.amount * l.line_total / nullif(l.o_gross, 0)
      from b2c_refund_rows r
      join b2c_l l on l.order_id = r.order_id
     where r.return_id is null
        or not exists (select 1 from return_totals t where t.return_id = r.return_id and t.total > 0)
  ),
  b2c_line_refund as (
    select line_id, sum(amount) as amount from b2c_alloc group by line_id
  ),
  b2c_refunded_qty as (
    select ri.order_item_id as line_id, max(ri.qty) as qty
      from return_items ri
     where exists (select 1 from b2c_refund_rows r where r.return_id = ri.return_id)
     group by ri.order_item_id
  ),
  b2c_rows as (
    select
      'b2c'::text as channel, l.order_id, o.order_no, l.id as line_id, o.sold_at,
      (o.raw_status not in ('pending_payment', 'cancelled', 'rejected')) as is_sale,
      o.raw_status as order_status,
      o.pm as payment_method,
      case
        when coalesce(orf.amount, 0) > 0 and orf.amount >= o.total then 'refunded'
        when coalesce(orf.amount, 0) > 0 then 'partially_refunded'
        when o.ps = 'pending' and o.pm = 'cod' and o.raw_status = 'delivered' then 'paid'
        else o.ps
      end as payment_status,
      case
        when coalesce(orf.amount, 0) <= 0 then 'none'
        when orf.amount >= o.total then 'full'
        else 'partial'
      end as refund_status,
      o.user_id as customer_id,
      o.address_snapshot->>'name' as customer_name,
      u.email::text as customer_email,
      o.address_snapshot->>'phone' as customer_phone,
      l.seller_id, s.business_name as seller_name,
      l.product_id, l.name as product_name, coalesce(pv.sku, p.sku) as sku,
      p.category_id, p.brand_id, l.condition,
      l.qty, l.unit_price, l.list_price, null::text as tier_label,
      l.line_total::numeric as gross,
      coalesce(o.discount * l.line_total::numeric / nullif(l.o_gross, 0), 0) as discount,
      -- The snapshot's frozen line, matched by position (both are ordered by
      -- order_items.id) and confirmed by its gross; the checkout stamp if not.
      coalesce(
        case when (f.lines -> (l.rn::int - 1) ->> 'gross')::numeric = l.line_total
             then (f.lines -> (l.rn::int - 1) ->> 'commission')::numeric end,
        l.commission_amount::numeric,
        0
      ) as commission,
      -- Settlement is per parcel (TCS, TDS and courier deductions are not per
      -- line), so each line carries its share by value.
      coalesce(f.settlement * l.line_total / nullif(f.gross, 0), l.net_to_seller::numeric, 0) as seller_earnings,
      coalesce(lr.amount, 0) as refund,
      coalesce(rq.qty, 0)::int as refunded_qty,
      null::uuid as agent_id,
      0::numeric as agent_reward,
      (f.posted_at is not null) as posted,
      o.total as order_total
    from b2c_l l
    join b2c_o o on o.id = l.order_id
    left join b2c_order_refund orf on orf.order_id = l.order_id
    left join b2c_line_refund lr on lr.line_id = l.id
    left join b2c_refunded_qty rq on rq.line_id = l.id
    left join order_financial_snapshots f on f.order_id = l.order_id and f.seller_id = l.seller_id
    left join products p on p.id = l.product_id
    left join product_variants pv on pv.id = l.variant_id
    left join sellers s on s.user_id = l.seller_id
    left join auth.users u on u.id = o.user_id
  ),
  b2b_o as (
    select bo.id, bo.order_no, bo.user_id, coalesce(bo.submitted_at, bo.created_at) as sold_at,
           bo.status::text as raw_status, bo.verified_at, bo.total, bo.address_snapshot
      from b2b_orders bo
     where (p_from is null or coalesce(bo.submitted_at, bo.created_at) >= p_from)
       and (p_to is null or coalesce(bo.submitted_at, bo.created_at) < p_to)
  ),
  b2b_coins as (
    select al.related_order_id as order_id,
           coalesce(sum(al.amount) filter (where al.entry_type = 'earn' and al.status <> 'rejected'), 0)
           - coalesce(sum(-al.amount) filter (where al.entry_type = 'reversal'), 0) as net_reward
      from agent_ledger al
      join b2b_o o on o.id = al.related_order_id
     where al.entry_type in ('earn', 'reversal')
     group by al.related_order_id
  ),
  b2b_l as (
    select bi.*, sum(bi.line_total) over (partition by bi.order_id) as o_gross
      from b2b_order_items bi
      join b2b_o o on o.id = bi.order_id
  ),
  b2b_rows as (
    select
      'b2b'::text, l.order_id, o.order_no, l.id, o.sold_at,
      (o.raw_status in ('payment_verified', 'confirmed', 'packed', 'shipped', 'delivered')),
      case o.raw_status when 'verification_pending' then 'placed' when 'payment_verified' then 'confirmed' else o.raw_status end,
      'bank_transfer'::text,
      case
        when o.raw_status = 'verification_pending' then 'pending'
        when o.raw_status = 'rejected' then 'failed'
        when o.raw_status = 'cancelled' and o.verified_at is null then 'pending'
        else 'paid'
      end,
      'none'::text,
      o.user_id,
      o.address_snapshot->>'name',
      u.email::text,
      o.address_snapshot->>'phone',
      l.seller_id, s.business_name,
      l.product_id, l.name, coalesce(pv.sku, p.sku),
      p.category_id, p.brand_id, l.condition::text,
      l.qty, l.unit_price, l.list_price, l.tier_label,
      l.line_total::numeric,
      0::numeric,
      coalesce(l.commission_amount, 0)::numeric,
      coalesce(l.net_to_seller, 0)::numeric,
      0::numeric,
      0,
      ar.agent_id,
      coalesce(c.net_reward * l.line_total / nullif(l.o_gross, 0), 0),
      null::boolean,
      o.total
    from b2b_l l
    join b2b_o o on o.id = l.order_id
    left join b2b_coins c on c.order_id = l.order_id
    left join agent_referrals ar on ar.buyer_id = o.user_id
    left join products p on p.id = l.product_id
    left join product_variants pv on pv.id = l.variant_id
    left join sellers s on s.user_id = l.seller_id
    left join auth.users u on u.id = o.user_id
  ),
  all_rows as (
    select * from b2c_rows
    union all
    select * from b2b_rows
  )
  select
    channel, order_id, order_no, line_id, sold_at, is_sale, order_status, payment_method, payment_status,
    refund_status, customer_id, customer_name, customer_email, customer_phone, seller_id, seller_name,
    product_id, product_name, sku, category_id, brand_id, condition, qty, unit_price, list_price, tier_label,
    gross, discount, commission, seller_earnings, refund, refunded_qty,
    -- Reversed in proportion to the refunded share of the line, never past it.
    commission * least(1, refund / nullif(gross, 0)),
    seller_earnings * least(1, refund / nullif(gross, 0)),
    agent_id, agent_reward, posted, order_total
  from all_rows;
$$;

-- A category and everything beneath it.
create or replace function sales_category_subtree(p_category_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with recursive t as (
    select id, 0 as depth from categories where id = p_category_id
    union all
    select c.id, t.depth + 1 from categories c join t on c.parent_id = t.id where t.depth < 10
  )
  select id from t;
$$;

-- p: { from, to (timestamptz, to exclusive), channel, seller_id, category_id,
--      brand_id, product_id, condition, payment_method, payment_status,
--      order_status, refund_status, agent_id, has_refund, q, include_non_sales }
create or replace function sales_lines_filtered(p jsonb)
returns setof sales_line_fact
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select l.*
    from sales_line_facts(nullif(p->>'from', '')::timestamptz, nullif(p->>'to', '')::timestamptz) l
   where (coalesce((p->>'include_non_sales')::boolean, false) or l.is_sale)
     and (nullif(p->>'channel', '') is null or l.channel = p->>'channel')
     and (nullif(p->>'seller_id', '') is null or l.seller_id = (p->>'seller_id')::uuid)
     and (nullif(p->>'category_id', '') is null or l.category_id in (select sales_category_subtree((p->>'category_id')::uuid)))
     and (nullif(p->>'brand_id', '') is null or l.brand_id = (p->>'brand_id')::uuid)
     and (nullif(p->>'product_id', '') is null or l.product_id = (p->>'product_id')::uuid)
     and (nullif(p->>'condition', '') is null or l.condition = p->>'condition')
     and (nullif(p->>'payment_method', '') is null or l.payment_method = p->>'payment_method')
     and (nullif(p->>'payment_status', '') is null or l.payment_status = p->>'payment_status')
     and (nullif(p->>'order_status', '') is null or l.order_status = p->>'order_status')
     and (nullif(p->>'refund_status', '') is null or l.refund_status = p->>'refund_status')
     and (nullif(p->>'agent_id', '') is null or l.agent_id = (p->>'agent_id')::uuid)
     and (not coalesce((p->>'has_refund')::boolean, false) or l.refund > 0)
     and (
       nullif(p->>'q', '') is null
       or l.order_no ilike '%' || (p->>'q') || '%'
       or l.customer_name ilike '%' || (p->>'q') || '%'
       or l.customer_email ilike '%' || (p->>'q') || '%'
       or l.customer_phone ilike '%' || (p->>'q') || '%'
       or l.seller_name ilike '%' || (p->>'q') || '%'
     );
$$;

-- ---------------------------------------------------------------------------
-- 4. Reports
-- ---------------------------------------------------------------------------

create or replace function admin_sales_overview(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with l as (select * from sales_lines_filtered(p)),
  lost as (
    select count(distinct order_id) as orders, coalesce(sum(gross), 0) as gross
      from sales_lines_filtered(p || '{"include_non_sales": true}'::jsonb)
     where not is_sale and order_status in ('cancelled', 'rejected')
  ),
  seg as (
    select channel,
           count(distinct order_id) as orders,
           coalesce(sum(qty), 0) as units,
           coalesce(sum(gross), 0) as gross,
           coalesce(sum(discount), 0) as discount,
           coalesce(sum(refund), 0) as refunds,
           coalesce(sum(commission - commission_reversed), 0) as commission,
           coalesce(sum(seller_earnings - earnings_reversed), 0) as seller_earnings,
           coalesce(sum(gross) filter (where payment_method = 'cod'), 0) as cod_gross,
           coalesce(sum(gross) filter (where payment_method = 'razorpay'), 0) as razorpay_gross,
           coalesce(sum(gross) filter (where payment_method = 'bank_transfer'), 0) as bank_transfer_gross,
           coalesce(sum(gross) filter (where agent_id is not null), 0) as agent_gross,
           coalesce(sum(agent_reward), 0) as agent_reward,
           coalesce(sum(greatest(list_price - unit_price, 0) * qty) filter (where list_price is not null), 0) as list_discount,
           count(*) filter (where list_price is not null) as list_recorded,
           count(*) as lines
      from l
     group by channel
  ),
  seg_json as (
    select channel, jsonb_build_object(
      'orders', orders, 'units', units,
      'gross', round(gross, 2), 'discount', round(discount, 2), 'refunds', round(refunds, 2),
      'net', round(gross - discount - refunds, 2),
      'commission', round(commission, 2), 'seller_earnings', round(seller_earnings, 2),
      'cod_gross', round(cod_gross, 2), 'razorpay_gross', round(razorpay_gross, 2),
      'bank_transfer_gross', round(bank_transfer_gross, 2),
      'agent_gross', round(agent_gross, 2), 'agent_reward', round(agent_reward, 2),
      'list_discount', round(list_discount, 2), 'list_recorded', list_recorded, 'lines', lines
    ) as j
    from seg
  )
  select jsonb_build_object(
    'gross',               round(coalesce(sum(gross), 0), 2),
    'discount',            round(coalesce(sum(discount), 0), 2),
    'refunds',             round(coalesce(sum(refund), 0), 2),
    'net',                 round(coalesce(sum(gross - discount - refund), 0), 2),
    'orders',              count(distinct order_id),
    'units',               coalesce(sum(qty), 0),
    'refunded_units',      coalesce(sum(refunded_qty), 0),
    'commission',          round(coalesce(sum(commission - commission_reversed), 0), 2),
    'commission_booked',   round(coalesce(sum(commission), 0), 2),
    'commission_reversed', round(coalesce(sum(commission_reversed), 0), 2),
    'seller_earnings',     round(coalesce(sum(seller_earnings - earnings_reversed), 0), 2),
    'earnings_reversed',   round(coalesce(sum(earnings_reversed), 0), 2),
    'agent_reward',        round(coalesce(sum(agent_reward), 0), 2),
    'cancelled_orders',    (select orders from lost),
    'cancelled_gross',     (select round(gross, 2) from lost),
    'b2c',                 (select j from seg_json where channel = 'b2c'),
    'b2b',                 (select j from seg_json where channel = 'b2b')
  )
  from l;
$$;

-- Buckets in India time, every bucket present (a quiet day is a zero, not a gap).
create or replace function admin_sales_trend(p jsonb, p_grain text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_grain text := case when p_grain in ('day', 'week', 'month') then p_grain else 'day' end;
  v_from timestamptz := nullif(p->>'from', '')::timestamptz;
  v_to timestamptz := coalesce(nullif(p->>'to', '')::timestamptz, now());
  v_out jsonb;
begin
  if v_from is null then
    select min(sold_at) into v_from from sales_lines_filtered(p);
    if v_from is null then return '[]'::jsonb; end if;
  end if;

  with l as (select * from sales_lines_filtered(p)),
  b as (
    select date_trunc(v_grain, l.sold_at at time zone 'Asia/Kolkata') as bucket,
           sum(gross) as gross,
           sum(gross - discount - refund) as net,
           sum(commission - commission_reversed) as commission,
           sum(gross) filter (where channel = 'b2c') as b2c,
           sum(gross) filter (where channel = 'b2b') as b2b,
           count(distinct order_id) as orders,
           sum(qty) as units
      from l
     group by 1
  ),
  s as (
    select generate_series(
             date_trunc(v_grain, v_from at time zone 'Asia/Kolkata'),
             date_trunc(v_grain, (v_to - interval '1 microsecond') at time zone 'Asia/Kolkata'),
             ('1 ' || v_grain)::interval
           ) as bucket
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'bucket', to_char(s.bucket, 'YYYY-MM-DD'),
           'gross', round(coalesce(b.gross, 0), 2),
           'net', round(coalesce(b.net, 0), 2),
           'commission', round(coalesce(b.commission, 0), 2),
           'b2c', round(coalesce(b.b2c, 0), 2),
           'b2b', round(coalesce(b.b2b, 0), 2),
           'orders', coalesce(b.orders, 0),
           'units', coalesce(b.units, 0)
         ) order by s.bucket), '[]'::jsonb)
    into v_out
    from s left join b on b.bucket = s.bucket;
  return v_out;
end;
$$;

-- One row per order. With a seller/category/brand filter the money columns
-- are that slice of the order; shipping and tax are always the whole order's.
create or replace function admin_sales_transactions(p jsonb, p_sort text, p_dir text, p_limit int, p_offset int)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with l as (select * from sales_lines_filtered(p)),
  o as (
    select l.channel, l.order_id, l.order_no, l.sold_at, l.customer_id, l.customer_name, l.customer_email,
           l.order_status, l.payment_method, l.payment_status, l.refund_status, l.order_total,
           array_agg(distinct l.seller_name) filter (where l.seller_name is not null) as sellers,
           array_agg(distinct l.product_name) as products,
           sum(l.qty)::int as qty,
           sum(l.gross) as gross,
           sum(l.discount) as discount,
           sum(l.refund) as refund,
           sum(l.gross - l.discount - l.refund) as net,
           sum(l.commission - l.commission_reversed) as commission,
           sum(l.seller_earnings - l.earnings_reversed) as seller_earnings,
           case
             when l.channel = 'b2b' then null
             when sum(l.refund) > 0 then 'adjusted'
             when bool_and(coalesce(l.posted, false)) then 'payable'
             when bool_or(coalesce(l.posted, false)) then 'partially_settled'
             else 'unsettled'
           end as financial_status
      from l
     group by l.channel, l.order_id, l.order_no, l.sold_at, l.customer_id, l.customer_name, l.customer_email,
              l.order_status, l.payment_method, l.payment_status, l.refund_status, l.order_total
  ),
  x as (
    select o.*,
           coalesce(bo.delivery_fee, b2.delivery_fee, 0) as shipping,
           coalesce(bo.tax, b2.tax, 0) as tax
      from o
      left join orders bo on o.channel = 'b2c' and bo.id = o.order_id
      left join b2b_orders b2 on o.channel = 'b2b' and b2.id = o.order_id
  ),
  page as (
    select * from x
     order by
       case when p_dir = 'asc' then
         case p_sort when 'gross' then gross when 'net' then net when 'commission' then commission
                     when 'seller_earnings' then seller_earnings when 'refund' then refund when 'qty' then qty::numeric end
       end asc nulls last,
       case when p_dir <> 'asc' then
         case p_sort when 'gross' then gross when 'net' then net when 'commission' then commission
                     when 'seller_earnings' then seller_earnings when 'refund' then refund when 'qty' then qty::numeric end
       end desc nulls last,
       case when p_dir = 'asc' and p_sort = 'order_no' then order_no end asc,
       case when p_dir <> 'asc' and p_sort = 'order_no' then order_no end desc,
       case when p_dir = 'asc' then sold_at end asc,
       case when p_dir <> 'asc' then sold_at end desc,
       order_id
     limit greatest(1, least(coalesce(p_limit, 25), 10000)) offset greatest(0, coalesce(p_offset, 0))
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'channel', channel, 'order_id', order_id, 'order_no', order_no, 'sold_at', sold_at,
        'customer_id', customer_id, 'customer_name', customer_name, 'customer_email', customer_email,
        'order_status', order_status, 'payment_method', payment_method, 'payment_status', payment_status,
        'refund_status', refund_status, 'financial_status', financial_status,
        'sellers', coalesce(to_jsonb(sellers), '[]'::jsonb), 'products', to_jsonb(products), 'qty', qty,
        'gross', round(gross, 2), 'discount', round(discount, 2), 'shipping', shipping, 'tax', tax,
        'net', round(net, 2), 'commission', round(commission, 2), 'seller_earnings', round(seller_earnings, 2),
        'refund', round(refund, 2), 'order_total', order_total
      )) from page), '[]'::jsonb)
  );
$$;

-- Per seller. Paid to seller = payouts paid inside the period. Pending payout
-- is a point-in-time figure: owed in the ledger now, plus live parcels not yet
-- posted (in transit, or delivered and inside the hold) with no open return.
create or replace function admin_sales_sellers(p jsonb, p_sort text, p_dir text, p_limit int, p_offset int)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with l as (select * from sales_lines_filtered(p)),
  agg as (
    select seller_id, max(seller_name) as seller_name,
           count(distinct order_id) as orders,
           sum(qty)::int as units,
           sum(gross) as gross, sum(discount) as discount, sum(refund) as refunds,
           sum(gross - discount - refund) as net,
           sum(commission - commission_reversed) as commission,
           sum(seller_earnings - earnings_reversed) as seller_earnings
      from l
     where seller_id is not null
     group by seller_id
  ),
  paid as (
    select seller_id, sum(net) as paid
      from payouts
     where status = 'paid'
       and (nullif(p->>'from', '') is null or paid_at >= (p->>'from')::timestamptz)
       and (nullif(p->>'to', '') is null or paid_at < (p->>'to')::timestamptz)
     group by seller_id
  ),
  owed as (
    select seller_id, sum(credit - debit) as amount
      from ledger_entries where account = 'seller_payable' and seller_id is not null
     group by seller_id
  ),
  unposted as (
    select f.seller_id, sum(f.settlement) as amount
      from order_financial_snapshots f
      join order_consignments c on c.order_id = f.order_id and c.seller_id = f.seller_id
     where f.posted_at is null and c.status <> 'cancelled'
       and not exists (
         select 1 from return_items ri join returns r on r.id = ri.return_id
          where ri.order_id = f.order_id and ri.seller_id = f.seller_id and r.status <> 'rejected'
       )
     group by f.seller_id
  ),
  x as (
    select a.*, coalesce(pd.paid, 0) as paid,
           coalesce(ow.amount, 0) + coalesce(up.amount, 0) as pending_payout
      from agg a
      left join paid pd on pd.seller_id = a.seller_id
      left join owed ow on ow.seller_id = a.seller_id
      left join unposted up on up.seller_id = a.seller_id
  ),
  page as (
    select * from x
     order by
       case when p_dir = 'asc' then
         case p_sort when 'orders' then orders::numeric when 'units' then units::numeric when 'gross' then gross
                     when 'net' then net when 'commission' then commission when 'seller_earnings' then seller_earnings
                     when 'refunds' then refunds when 'paid' then paid when 'pending_payout' then pending_payout end
       end asc nulls last,
       case when p_dir <> 'asc' then
         case p_sort when 'orders' then orders::numeric when 'units' then units::numeric when 'gross' then gross
                     when 'net' then net when 'commission' then commission when 'seller_earnings' then seller_earnings
                     when 'refunds' then refunds when 'paid' then paid when 'pending_payout' then pending_payout end
       end desc nulls last,
       gross desc, seller_id
     limit greatest(1, least(coalesce(p_limit, 25), 10000)) offset greatest(0, coalesce(p_offset, 0))
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'seller_id', seller_id, 'seller_name', seller_name, 'orders', orders, 'units', units,
        'gross', round(gross, 2), 'discount', round(discount, 2), 'refunds', round(refunds, 2),
        'net', round(net, 2), 'commission', round(commission, 2), 'seller_earnings', round(seller_earnings, 2),
        'paid', round(paid, 2), 'pending_payout', round(pending_payout, 2)
      )) from page), '[]'::jsonb)
  );
$$;

create or replace function admin_sales_products(p jsonb, p_sort text, p_dir text, p_limit int, p_offset int)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with l as (select * from sales_lines_filtered(p)),
  agg as (
    select l.product_id,
           -- A line whose listing was deleted still groups by its snapshot name.
           case when l.product_id is null then l.product_name end as orphan_name,
           max(l.product_name) as product_name,
           max(l.sku) as sku,
           max(l.seller_name) as seller_name,
           max(l.category_id::text)::uuid as category_id,
           sum(l.qty)::int as units,
           sum(l.gross) as gross,
           sum(l.gross - l.discount - l.refund) as net,
           sum(l.refunded_qty)::int as refunded_units,
           count(distinct l.order_id) as orders
      from l
     group by l.product_id, case when l.product_id is null then l.product_name end
  ),
  x as (
    select a.*, c.name as category_name, pr.stock as current_stock,
           a.gross / nullif(a.units, 0) as asp
      from agg a
      left join categories c on c.id = a.category_id
      left join products pr on pr.id = a.product_id
  ),
  page as (
    select * from x
     order by
       case when p_dir = 'asc' then
         case p_sort when 'units' then units::numeric when 'gross' then gross when 'net' then net
                     when 'asp' then asp when 'refunded_units' then refunded_units::numeric end
       end asc nulls last,
       case when p_dir <> 'asc' then
         case p_sort when 'units' then units::numeric when 'gross' then gross when 'net' then net
                     when 'asp' then asp when 'refunded_units' then refunded_units::numeric end
       end desc nulls last,
       gross desc, product_name
     limit greatest(1, least(coalesce(p_limit, 25), 10000)) offset greatest(0, coalesce(p_offset, 0))
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'product_id', product_id, 'product_name', product_name, 'sku', sku, 'seller_name', seller_name,
        'category_name', category_name, 'units', units, 'orders', orders,
        'gross', round(gross, 2), 'net', round(net, 2), 'asp', round(asp, 2),
        'refunded_units', refunded_units, 'current_stock', current_stock
      )) from page), '[]'::jsonb)
  );
$$;

-- Category → subcategory → brand → product, each level its own totals (orders
-- are counted distinct per level, so they are not the sum of the level below).
create or replace function admin_sales_categories(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with recursive cat as (
    select id, name, id as root_id, name as root_name, null::uuid as sub_id, null::text as sub_name, 0 as depth
      from categories where parent_id is null
    union all
    select c.id, c.name, cat.root_id, cat.root_name,
           case when cat.depth = 0 then c.id else cat.sub_id end,
           case when cat.depth = 0 then c.name else cat.sub_name end,
           cat.depth + 1
      from categories c join cat on c.parent_id = cat.id
     where cat.depth < 10
  ),
  l as (select * from sales_lines_filtered(p)),
  x as (
    select l.*, cat.root_id, cat.root_name, cat.sub_id, cat.sub_name, b.name as brand_name
      from l
      left join cat on cat.id = l.category_id
      left join brands b on b.id = l.brand_id
  ),
  g as (
    select grouping(sub_id, brand_id, product_id) as gbits,
           root_id, max(root_name) as root_name,
           sub_id, max(sub_name) as sub_name,
           brand_id, max(brand_name) as brand_name,
           product_id, max(product_name) as product_name,
           sum(gross) as gross, sum(gross - discount - refund) as net, sum(qty)::int as units,
           count(distinct order_id) as orders,
           sum(commission - commission_reversed) as commission, sum(refund) as refunds
      from x
     group by grouping sets ((root_id), (root_id, sub_id), (root_id, sub_id, brand_id), (root_id, sub_id, brand_id, product_id))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'level', case gbits when 7 then 1 when 3 then 2 when 1 then 3 else 4 end,
           'root_id', root_id, 'root_name', root_name, 'sub_id', sub_id, 'sub_name', sub_name,
           'brand_id', brand_id, 'brand_name', brand_name, 'product_id', product_id, 'product_name', product_name,
           'gross', round(gross, 2), 'net', round(net, 2), 'units', units, 'orders', orders,
           'commission', round(commission, 2), 'refunds', round(refunds, 2)
         ) order by gross desc), '[]'::jsonb)
    from g;
$$;

-- Every agent, with honest zeros. Coins are counted by ledger date; sales by
-- the order's date, through the B2B buyers they referred.
create or replace function admin_sales_agents(p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with l as (select * from sales_lines_filtered(p) where agent_id is not null),
  sales as (
    select agent_id, count(distinct order_id) as orders, count(distinct customer_id) as buying_customers,
           sum(gross) as gross, sum(gross - discount - refund) as net
      from l group by agent_id
  ),
  refs as (
    select agent_id, count(*) as referred,
           count(*) filter (where (nullif(p->>'from', '') is null or registered_at >= (p->>'from')::timestamptz)
                              and (nullif(p->>'to', '') is null or registered_at < (p->>'to')::timestamptz)) as referred_in_period
      from agent_referrals group by agent_id
  ),
  coins as (
    select agent_id,
           coalesce(sum(amount) filter (where entry_type = 'earn' and status <> 'rejected'), 0) as earned,
           coalesce(sum(-amount) filter (where entry_type = 'reversal'), 0)
             + coalesce(sum(amount) filter (where entry_type = 'earn' and status = 'rejected'), 0) as reversed
      from agent_ledger
     where (nullif(p->>'from', '') is null or created_at >= (p->>'from')::timestamptz)
       and (nullif(p->>'to', '') is null or created_at < (p->>'to')::timestamptz)
     group by agent_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'agent_id', a.user_id, 'agent_name', a.display_name, 'referral_code', a.referral_code,
           'referred', coalesce(r.referred, 0), 'referred_in_period', coalesce(r.referred_in_period, 0),
           'buying_customers', coalesce(s.buying_customers, 0),
           'orders', coalesce(s.orders, 0),
           'gross', round(coalesce(s.gross, 0), 2), 'net', round(coalesce(s.net, 0), 2),
           'coins_earned', coalesce(c.earned, 0), 'coins_reversed', coalesce(c.reversed, 0)
         ) order by coalesce(s.gross, 0) desc, a.display_name), '[]'::jsonb)
    from agents a
    left join refs r on r.agent_id = a.user_id
    left join sales s on s.agent_id = a.user_id
    left join coins c on c.agent_id = a.user_id
   where nullif(p->>'agent_id', '') is null or a.user_id = (p->>'agent_id')::uuid;
$$;

revoke all on function order_items_stamp_list_price() from public, anon, authenticated;
revoke all on function b2b_order_items_stamp_list_price() from public, anon, authenticated;
revoke all on function sales_line_facts(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function sales_category_subtree(uuid) from public, anon, authenticated;
revoke all on function sales_lines_filtered(jsonb) from public, anon, authenticated;
revoke all on function admin_sales_overview(jsonb) from public, anon, authenticated;
revoke all on function admin_sales_trend(jsonb, text) from public, anon, authenticated;
revoke all on function admin_sales_transactions(jsonb, text, text, int, int) from public, anon, authenticated;
revoke all on function admin_sales_sellers(jsonb, text, text, int, int) from public, anon, authenticated;
revoke all on function admin_sales_products(jsonb, text, text, int, int) from public, anon, authenticated;
revoke all on function admin_sales_categories(jsonb) from public, anon, authenticated;
revoke all on function admin_sales_agents(jsonb) from public, anon, authenticated;

commit;
