-- 114_return_shipping_and_hold.sql
--
-- 1. THE RETURN COURIER IS THE SELLER'S — NOW ACTUALLY CHARGED.
--    The owner's rule (2026-10-01, the seller policy and the returns page):
--    return pickup is free for the buyer and the seller pays the courier,
--    whatever the reason. Nothing recorded or deducted it. Now the admin
--    records it when a return is received (return_shipping_charges, one row
--    per return and seller), and:
--      * before the parcel's settlement posts, it is added to the settlement's
--        delivery deduction (finance_snapshot_parcel: `shipping`);
--      * a parcel whose every line came back settles at minus the charge —
--        the seller owes it — instead of at ₹0 (110);
--      * a parcel already posted is charged on its own ledger entry
--        ('adjustment', key return_shipping:<return>:<seller>) the moment the
--        charge is recorded.
--
-- 2. A SETTLEMENT WAITS OUT THE RETURN WINDOW.
--    finance_post_eligible() paid a parcel settlement_hold_days (7) after
--    delivery, but a listing's return window can be up to 30 days (093), and
--    a return request is allowed for the order's LONGEST window
--    (features/orders/server.ts orderReturnTerms). A seller could be paid on
--    day 7 for goods returned and refunded on day 20, with nothing
--    recovering it. Now a parcel waits for the later of the hold and the
--    order's return window (order_return_window_days, the same rule as the
--    request check). The reconciliation page flags any refund that still
--    lands after a settlement posted, for recovery by adjustment.

begin;

create table if not exists return_shipping_charges (
  return_id   uuid not null references returns(id),
  seller_id   uuid not null,
  amount      integer not null check (amount > 0 and amount <= 10000),  -- whole rupees, the courier's charge
  note        text,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  -- The ledger transaction that charged it: the parcel's sale (charged inside
  -- the settlement) or its own adjustment (parcel already posted).
  posted_txn  uuid,
  primary key (return_id, seller_id)
);
alter table return_shipping_charges enable row level security;
revoke all on return_shipping_charges from anon, authenticated;

-- 2. The order's return window — the rule the return request uses: the
--    longest window among its returnable or replacement listings, else the
--    platform's 7 days (damaged, defective or wrong items are always
--    returnable). A listing since deleted counts as the platform default.
create or replace function order_return_window_days(p_order_id uuid)
returns int
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select greatest(7, coalesce(max(case
           when p.id is null then 7
           when p.return_policy = 'non_returnable' then 7
           else p.return_window_days
         end), 7))::int
    from order_items oi
    left join products p on p.id = oi.product_id
   where oi.order_id = p_order_id;
$$;
revoke all on function order_return_window_days(uuid) from public, anon, authenticated;

-- 1a. The snapshot charges the return courier (from 111's version).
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
  v_retship  numeric;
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

  -- The return courier, the seller's on every return (114): recorded per
  -- return and seller when the goods come back.
  select coalesce(sum(rsc.amount), 0) into v_retship
    from return_shipping_charges rsc
    join returns r on r.id = rsc.return_id
   where r.order_id = p_order_id and rsc.seller_id = p_seller_id and r.status <> 'rejected';

  if jsonb_array_length(v_lines) = 0 then
    if v_returned = 0 then return; end if;  -- no lines at all: nothing to snapshot
    -- Every line came back: nothing earned; the seller owes the return courier.
    insert into order_financial_snapshots as s (
      order_id, seller_id, gross, taxable, product_gst, commission, platform_fee, gst_on_fees,
      shipping, tcs, tds, tds_pct, settlement, lines, rules, computed_at
    ) values (p_order_id, p_seller_id, 0, 0, 0, 0, 0, 0, v_retship, 0, 0, coalesce(v_existing.tds_pct, 0), -v_retship, '[]'::jsonb, v_rules, now())
    on conflict (order_id, seller_id) do update set
      gross = 0, taxable = 0, product_gst = 0, commission = 0, platform_fee = 0, gst_on_fees = 0,
      shipping = excluded.shipping, tcs = 0, tds = 0, settlement = excluded.settlement, lines = '[]'::jsonb, computed_at = now()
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

  -- Delivery the seller pays: their free-delivery courier charge, plus any
  -- return courier (114).
  b := finance_breakdown(v_lines, coalesce(v_ship, 0) + v_retship, v_tcs, v_pan, v_rules);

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
revoke all on function finance_snapshot_parcel(uuid, uuid, jsonb) from public, anon, authenticated;

-- 1b + 2. The poster: waits out the return window; posts a parcel that owes
--         only the return courier; marks the charges it took (from 110's).
create or replace function finance_post_eligible()
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  s        order_financial_snapshots;
  k        record;
  v_txn    uuid;
  v_no     text;
  v_back   int;
  n        int := 0;
  v_hold   int := (select settlement_hold_days from finance_settings where id = 1);
begin
  for k in
    select f.order_id, f.seller_id
      from order_financial_snapshots f
      join order_consignments c on c.order_id = f.order_id and c.seller_id = f.seller_id
      join orders o on o.id = f.order_id
     where f.posted_at is null
       and c.status = 'delivered'
       and coalesce(c.delivered_at, o.delivered_at) is not null
       -- The later of the hold and the order's return window (114): a seller
       -- is never paid for goods a customer may still send back.
       and coalesce(c.delivered_at, o.delivered_at) + make_interval(days => greatest(v_hold, order_return_window_days(f.order_id))) < now()
       and not exists (
         select 1 from return_items ri join returns r on r.id = ri.return_id
          where ri.order_id = f.order_id and ri.seller_id = f.seller_id
            and r.status in ('requested', 'approved', 'received')
       )
     for update of f skip locked
  loop
    perform finance_snapshot_parcel(k.order_id, k.seller_id);
    select * into s from order_financial_snapshots where order_id = k.order_id and seller_id = k.seller_id;

    -- A ₹0 parcel (a free test order, or every line returned) settles with nothing to post.
    if s.gross = 0 and s.settlement = 0 then
      update order_financial_snapshots set posted_at = now() where order_id = s.order_id and seller_id = s.seller_id;
      continue;
    end if;

    select order_no into v_no from orders where id = s.order_id;
    select count(distinct ri.order_item_id) into v_back
      from return_items ri join returns r on r.id = ri.return_id
     where ri.order_id = s.order_id and ri.seller_id = s.seller_id and r.status = 'refunded' and ri.amount > 0;
    v_txn := ledger_post(
      'sale', 'sale:' || s.order_id || ':' || s.seller_id,
      'Order ' || v_no || case
        when s.gross = 0 then ' — every item returned; return courier charged'
        else ' — delivered, return window over'
          || case when v_back > 0 then ' (' || v_back || ' returned item' || case when v_back = 1 then '' else 's' end || ' left out)' else '' end
      end,
      jsonb_build_array(
        jsonb_build_object('account', 'clearing',             'amount',  s.gross),
        jsonb_build_object('account', 'seller_payable',       'amount', -s.settlement, 'seller_id', s.seller_id),
        jsonb_build_object('account', 'commission_revenue',   'amount', -s.commission),
        jsonb_build_object('account', 'platform_fee_revenue', 'amount', -s.platform_fee),
        jsonb_build_object('account', 'gst_on_fees_payable',  'amount', -s.gst_on_fees),
        jsonb_build_object('account', 'tcs_payable',          'amount', -s.tcs),
        jsonb_build_object('account', 'tds_payable',          'amount', -s.tds),
        jsonb_build_object('account', 'shipping_recovery',    'amount', -s.shipping)
      ),
      s.order_id, s.seller_id
    );
    update order_financial_snapshots set posted_txn = v_txn, posted_at = now()
     where order_id = s.order_id and seller_id = s.seller_id;
    -- The return courier charges this settlement took (114).
    update return_shipping_charges rsc set posted_txn = v_txn
      from returns r
     where r.id = rsc.return_id and r.order_id = s.order_id and rsc.seller_id = s.seller_id and rsc.posted_txn is null;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function finance_post_eligible() from public, anon, authenticated;

-- 1c. Recording a charge: an unposted parcel's snapshot takes it at once; a
--     posted one is charged on its own entry.
create or replace function return_shipping_charge_apply()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order uuid;
  v_no    text;
  v_snap  order_financial_snapshots;
  v_txn   uuid;
begin
  select order_id into v_order from returns where id = new.return_id;
  select * into v_snap from order_financial_snapshots where order_id = v_order and seller_id = new.seller_id;
  if found and v_snap.posted_at is not null then
    select order_no into v_no from orders where id = v_order;
    v_txn := ledger_post(
      'adjustment', 'return_shipping:' || new.return_id || ':' || new.seller_id,
      'Return courier for order ' || coalesce(v_no, v_order::text) || ' (seller pays return shipping)',
      jsonb_build_array(
        jsonb_build_object('account', 'seller_payable',    'amount',  new.amount, 'seller_id', new.seller_id),
        jsonb_build_object('account', 'shipping_recovery', 'amount', -new.amount)
      ),
      v_order, new.seller_id, null, new.created_by
    );
    update return_shipping_charges set posted_txn = v_txn
     where return_id = new.return_id and seller_id = new.seller_id;
  else
    perform finance_snapshot_parcel(v_order, new.seller_id);
  end if;
  return null;
end;
$$;
drop trigger if exists return_shipping_charge_apply on return_shipping_charges;
create trigger return_shipping_charge_apply
  after insert on return_shipping_charges
  for each row execute function return_shipping_charge_apply();
revoke all on function return_shipping_charge_apply() from public, anon, authenticated;

commit;
