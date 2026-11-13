-- 111_coupons_cod_paid_sales_keyed.sql
--
-- Second finance audit (2026-11-13): coupons, COD, refunds and the sales
-- reports.
--
-- 1. A DELIVERED COD ORDER IS PAID.
--    mark_cod_placed() moves a COD order to 'placed' and nothing ever set its
--    payment_status to 'paid' — not even on delivery, when the courier has
--    collected the cash. So every report and check that counts sales as
--    payment_status = 'paid' (the admin and seller Sales master sheets, the
--    customer master sheet, dashboard revenue, a customer's lifetime orders,
--    the first-order coupon check) left out every COD sale. A COD order now
--    becomes 'paid' when it is delivered; delivered COD orders are backfilled.
--
-- 2. A COUPON USE ON AN ORDER THAT WENT NOWHERE IS RELEASED.
--    place_order() records the use when the order is created, before payment,
--    and nothing released it: a failed payment, an expired checkout or a
--    cancellation used the coupon up for good (per customer and in total).
--    An order becoming 'cancelled' or 'rejected' now deletes its coupon uses;
--    existing ones on such orders are released. (The app also releases uses
--    on unpaid orders past expiry, before the daily cron cancels them.)
--
-- 3. "FIRST ORDER ONLY" MEANS THE CUSTOMER'S FIRST ORDER.
--    place_order() counted only orders with payment_status 'paid', so a
--    customer whose orders were all COD could use first-order coupons again
--    and again. A trigger on coupon_redemptions now refuses the use when the
--    customer has any other order that went through (not awaiting payment,
--    cancelled or rejected) — raised as 'coupon_first_order_only', the code
--    place_order already used.
--
-- 4. SETTLEMENT LINES KNOW THEIR ORDER LINE; SALES REPORTS USE IT.
--    The settlement snapshot's lines now carry order_item_id
--    (finance_breakdown passes it through; finance_snapshot_parcel sets it),
--    and every unposted snapshot is recomputed to carry it — its figures do
--    not change. sales_line_facts() matches a line by that id: since 110 a
--    line a refunded return took back is left out of the settlement, and
--    matching by position would hand its earnings to the wrong line.
--
-- 5. A REFUND REVERSES COMMISSION AND EARNINGS IN FULL.
--    sales_line_facts() reversed them by refund ÷ the line's price BEFORE the
--    coupon, but the refund is out of what the customer paid AFTER it, so a
--    fully refunded coupon order never reversed fully. Now divided by the
--    price after the coupon.

begin;

-- 1. COD: paid on delivery ----------------------------------------------------
create or replace function orders_cod_paid_on_delivery()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'delivered' and old.status is distinct from 'delivered'
     and new.payment_method = 'cod' and new.payment_status = 'pending' then
    new.payment_status := 'paid';
  end if;
  return new;
end;
$$;
drop trigger if exists orders_cod_paid_on_delivery on orders;
create trigger orders_cod_paid_on_delivery
  before update of status on orders
  for each row execute function orders_cod_paid_on_delivery();
revoke all on function orders_cod_paid_on_delivery() from public, anon, authenticated;

update orders set payment_status = 'paid'
 where payment_method = 'cod' and status = 'delivered' and payment_status = 'pending';

-- 2. Coupon uses released with a cancelled or rejected order ---------------------
create or replace function orders_release_coupon_uses()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status in ('cancelled', 'rejected') and old.status is distinct from new.status then
    delete from coupon_redemptions where order_id = new.id;
  end if;
  return new;
end;
$$;
drop trigger if exists orders_release_coupon_uses on orders;
create trigger orders_release_coupon_uses
  after update of status on orders
  for each row execute function orders_release_coupon_uses();
revoke all on function orders_release_coupon_uses() from public, anon, authenticated;

delete from coupon_redemptions cr
 using orders o
 where o.id = cr.order_id and o.status in ('cancelled', 'rejected');

-- 3. First-order coupons: the customer's first order that went through ---------
create or replace function coupon_redemptions_first_order()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (select 1 from coupons c where c.id = new.coupon_id and c.first_order_only)
     and exists (select 1 from orders o
                  where o.user_id = new.user_id
                    and o.id is distinct from new.order_id
                    and o.status not in ('pending_payment', 'cancelled', 'rejected')) then
    raise exception 'coupon_first_order_only';
  end if;
  return new;
end;
$$;
drop trigger if exists coupon_redemptions_first_order on coupon_redemptions;
create trigger coupon_redemptions_first_order
  before insert on coupon_redemptions
  for each row execute function coupon_redemptions_first_order();
revoke all on function coupon_redemptions_first_order() from public, anon, authenticated;

-- 4. Settlement lines carry their order line ---------------------------------
create or replace function finance_breakdown(p_lines jsonb, p_shipping numeric, p_tcs numeric, p_has_pan boolean, p_rules jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public
as $function$
declare
  v_default_pct numeric := (p_rules->>'product_gst_pct')::numeric;
  l        jsonb;
  f        jsonb;
  v_lines  jsonb := '[]'::jsonb;
  v_gross  numeric := 0;
  v_tax    numeric := 0;
  v_comm   numeric := 0;
  v_fee    numeric := 0;
  lg       numeric;
  lp       numeric;
  lt       numeric;
  lc       numeric;
  lf       numeric;
  v_gstfee numeric;
  v_ship   numeric := round(coalesce(p_shipping, 0), 2);
  v_tcs    numeric;
  v_tdspct numeric := case when p_has_pan then (p_rules->>'tds_pct')::numeric else (p_rules->>'tds_no_pan_pct')::numeric end;
  v_tds    numeric;
begin
  for l in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    lg := round((l->>'gross')::numeric, 2);
    -- The line's own GST rate (migration 103); the platform rate for lines
    -- that predate it, and for estimates made without one.
    lp := coalesce(nullif(l->>'gst_pct', '')::numeric, v_default_pct);
    lt := round(lg / (1 + lp / 100), 2);
    lc := round(case when p_rules->>'commission_basis' = 'inclusive' then lg else lt end
                * coalesce((l->>'commission_pct')::numeric, 0) / 100, 2);
    lf := 0;
    for f in select * from jsonb_array_elements(coalesce(p_rules->'fees', '[]'::jsonb)) loop
      if f->>'basis' = 'per_item' and (f->>'category_id' is null or f->>'category_id' = l->>'category_id') then
        lf := lf + (f->>'amount')::numeric * coalesce((l->>'qty')::int, 1);
      end if;
    end loop;
    v_gross := v_gross + lg;
    v_tax := v_tax + lt;
    v_comm := v_comm + lc;
    v_fee := v_fee + lf;
    v_lines := v_lines || (jsonb_build_object(
      'gross', lg, 'taxable', lt, 'gst_pct', lp, 'qty', coalesce((l->>'qty')::int, 1),
      'commission_pct', coalesce((l->>'commission_pct')::numeric, 0), 'commission', lc, 'platform_fee', lf,
      'category_id', l->>'category_id', 'name', l->>'name'
    ) || case when l ? 'order_item_id' then jsonb_build_object('order_item_id', l->'order_item_id') else '{}'::jsonb end);
  end loop;

  -- Per-parcel fees: once each, when any line is in the rule's category (or it has none).
  for f in select * from jsonb_array_elements(coalesce(p_rules->'fees', '[]'::jsonb)) loop
    if f->>'basis' = 'per_parcel' and jsonb_array_length(v_lines) > 0
       and (f->>'category_id' is null or exists (select 1 from jsonb_array_elements(v_lines) x where x->>'category_id' = f->>'category_id')) then
      v_fee := v_fee + (f->>'amount')::numeric;
    end if;
  end loop;

  v_gstfee := round((v_comm + v_fee) * (p_rules->>'fee_gst_pct')::numeric / 100, 2);
  v_tcs := round(coalesce(p_tcs, v_tax * (p_rules->>'tcs_pct')::numeric / 100), 2);
  v_tds := round(v_tax * v_tdspct / 100, 2);

  return jsonb_build_object(
    'gross', v_gross,
    'taxable', v_tax,
    'product_gst', v_gross - v_tax,
    'commission', v_comm,
    'platform_fee', round(v_fee, 2),
    'gst_on_fees', v_gstfee,
    'shipping', v_ship,
    'tcs', v_tcs,
    'tds', v_tds,
    'tds_pct', v_tdspct,
    'settlement', v_gross - v_comm - round(v_fee, 2) - v_gstfee - v_ship - v_tcs - v_tds,
    'lines', v_lines
  );
end;
$function$;

create or replace function finance_snapshot_parcel(p_order_id uuid, p_seller_id uuid, p_rules jsonb default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_existing order_financial_snapshots;
  v_rules    jsonb;
  v_lines    jsonb;
  v_returned int;
  v_ship     numeric;
  v_tcs      numeric;
  v_rate     numeric;
  v_kept     numeric;
  v_pan      boolean;
  b          jsonb;
begin
  select * into v_existing from order_financial_snapshots where order_id = p_order_id and seller_id = p_seller_id;
  if found and v_existing.posted_at is not null then return; end if;  -- final once posted
  v_rules := coalesce(v_existing.rules, p_rules, finance_rules(coalesce((select placed_at from orders where id = p_order_id), now())));

  -- Taken back by a refunded return = it has a credit note (106): not sold.
  select count(*) into v_returned
    from order_items oi
   where oi.order_id = p_order_id and oi.seller_id = p_seller_id
     and exists (select 1 from return_items ri join returns r on r.id = ri.return_id
                  where ri.order_item_id = oi.id and r.status = 'refunded' and ri.amount > 0);

  select coalesce(jsonb_agg(jsonb_build_object(
           'order_item_id', oi.id,
           'gross', oi.line_total, 'qty', oi.qty, 'commission_pct', coalesce(oi.commission_pct, 0),
           'gst_pct', oi.gst_rate_pct,
           'category_id', p.category_id, 'name', oi.name) order by oi.id), '[]'::jsonb)
    into v_lines
    from order_items oi
    left join products p on p.id = oi.product_id
   where oi.order_id = p_order_id and oi.seller_id = p_seller_id
     and not exists (select 1 from return_items ri join returns r on r.id = ri.return_id
                      where ri.order_item_id = oi.id and r.status = 'refunded' and ri.amount > 0);

  if jsonb_array_length(v_lines) = 0 then
    if v_returned = 0 then return; end if;  -- no lines at all: nothing to snapshot
    -- Every line came back: nothing is owed either way.
    insert into order_financial_snapshots as s (
      order_id, seller_id, gross, taxable, product_gst, commission, platform_fee, gst_on_fees,
      shipping, tcs, tds, tds_pct, settlement, lines, rules, computed_at
    ) values (p_order_id, p_seller_id, 0, 0, 0, 0, 0, 0, 0, 0, 0, coalesce(v_existing.tds_pct, 0), 0, '[]'::jsonb, v_rules, now())
    on conflict (order_id, seller_id) do update set
      gross = 0, taxable = 0, product_gst = 0, commission = 0, platform_fee = 0, gst_on_fees = 0,
      shipping = 0, tcs = 0, tds = 0, settlement = 0, lines = '[]'::jsonb, computed_at = now()
    where s.posted_at is null;
    return;
  end if;

  select case when c.seller_pays_shipping then c.seller_shipping_charge else 0 end, c.tcs_amount, c.tcs_rate
    into v_ship, v_tcs, v_rate
    from order_consignments c where c.order_id = p_order_id and c.seller_id = p_seller_id;

  if v_returned > 0 then
    -- TCS on what the seller keeps: the kept lines' taxable value (the same
    -- formula as order_consignment_stamp_tcs) at the parcel's own rate.
    select round(coalesce(sum(oi.line_total::numeric / (1 + coalesce(oi.gst_rate_pct, 18) / 100)), 0), 2)
      into v_kept
      from order_items oi
     where oi.order_id = p_order_id and oi.seller_id = p_seller_id
       and not exists (select 1 from return_items ri join returns r on r.id = ri.return_id
                        where ri.order_item_id = oi.id and r.status = 'refunded' and ri.amount > 0);
    v_tcs := round(v_kept * coalesce(v_rate, 0), 2);
  end if;

  v_pan := exists (select 1 from sellers where user_id = p_seller_id and nullif(trim(pan_number), '') is not null);

  b := finance_breakdown(v_lines, coalesce(v_ship, 0), v_tcs, v_pan, v_rules);

  insert into order_financial_snapshots as s (
    order_id, seller_id, gross, taxable, product_gst, commission, platform_fee, gst_on_fees,
    shipping, tcs, tds, tds_pct, settlement, lines, rules, computed_at
  ) values (
    p_order_id, p_seller_id, (b->>'gross')::numeric, (b->>'taxable')::numeric, (b->>'product_gst')::numeric,
    (b->>'commission')::numeric, (b->>'platform_fee')::numeric, (b->>'gst_on_fees')::numeric,
    (b->>'shipping')::numeric, (b->>'tcs')::numeric, (b->>'tds')::numeric, (b->>'tds_pct')::numeric,
    (b->>'settlement')::numeric, b->'lines', v_rules, now()
  )
  on conflict (order_id, seller_id) do update set
    gross = excluded.gross, taxable = excluded.taxable, product_gst = excluded.product_gst,
    commission = excluded.commission, platform_fee = excluded.platform_fee, gst_on_fees = excluded.gst_on_fees,
    shipping = excluded.shipping, tcs = excluded.tcs, tds = excluded.tds, tds_pct = excluded.tds_pct,
    settlement = excluded.settlement, lines = excluded.lines, computed_at = now()
  where s.posted_at is null;
end;
$function$;
revoke all on function finance_breakdown(jsonb, numeric, numeric, boolean, jsonb) from public, anon, authenticated;
revoke all on function finance_snapshot_parcel(uuid, uuid, jsonb) from public, anon, authenticated;

do $$
declare k record;
begin
  for k in select order_id, seller_id from order_financial_snapshots where posted_at is null loop
    perform finance_snapshot_parcel(k.order_id, k.seller_id);
  end loop;
end $$;

-- 4–5. Sales reports: keyed lines, reversal net of the coupon -------------------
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
      -- 111: a snapshot whose lines carry their order-line ids is matched by
      -- id; a line it does not hold was taken back by a refunded return (110)
      -- and earns nothing. Older snapshots still match by position.
      case when fk.keyed then coalesce((fl.line->>'commission')::numeric, 0)
      else coalesce(
        case when (f.lines -> (l.rn::int - 1) ->> 'gross')::numeric = l.line_total
             then (f.lines -> (l.rn::int - 1) ->> 'commission')::numeric end,
        l.commission_amount::numeric,
        0
      ) end as commission,
      -- Settlement is per parcel (TCS, TDS and courier deductions are not per
      -- line), so each line carries its share by value.
      case when fk.keyed then
             case when fl.line is null then 0 else coalesce(f.settlement * l.line_total / nullif(f.gross, 0), 0) end
           else coalesce(f.settlement * l.line_total / nullif(f.gross, 0), l.net_to_seller::numeric, 0) end as seller_earnings,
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
    left join lateral (
      select x as line
        from jsonb_array_elements(case when jsonb_typeof(f.lines) = 'array' then f.lines else '[]'::jsonb end) x
       where x->>'order_item_id' = l.id::text
       limit 1
    ) fl on true
    left join lateral (
      select coalesce(bool_or(x ? 'order_item_id'), false)
             or (f.posted_at is not null and jsonb_typeof(f.lines) = 'array' and jsonb_array_length(f.lines) = 0) as keyed
        from jsonb_array_elements(case when jsonb_typeof(f.lines) = 'array' then f.lines else '[]'::jsonb end) x
    ) fk on true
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
    -- Reversed in proportion to the refunded share of what the customer paid
    -- for the line (after the coupon — the refund is out of that), never past
    -- it. Dividing by the price before the coupon left a fully refunded
    -- coupon order with commission and earnings never fully reversed.
    -- A line the customer paid nothing for has nothing to reverse (0, never NULL,
    -- which sum() would silently drop with the line's commission).
    coalesce(commission * least(1, refund / nullif(gross - discount, 0)), 0),
    coalesce(seller_earnings * least(1, refund / nullif(gross - discount, 0)), 0),
    agent_id, agent_reward, posted, order_total
  from all_rows;
$$;
revoke all on function sales_line_facts(timestamptz, timestamptz) from public, anon, authenticated;

commit;
