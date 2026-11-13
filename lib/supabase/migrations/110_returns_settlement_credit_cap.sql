-- 110_returns_settlement_credit_cap.sql
--
-- Three money bugs found in the finance/GST audit of 2026-11-13.
--
-- 1. A PARTIAL RETURN HELD THE WHOLE PARCEL'S SETTLEMENT FOREVER.
--    finance_post_eligible() skipped any parcel with a return that was not
--    rejected — including returns long since refunded — so a seller whose
--    customer returned one item of three was never paid for the two kept, and a
--    fully returned parcel sat in "on hold" for ever. Now:
--      * only a return still in progress (requested / approved / received)
--        holds the parcel;
--      * lines a refunded return took back (ri.amount > 0 — exactly the lines
--        that got a credit note, 106) are left out of the settlement, and the
--        TCS withheld is the kept lines' taxable value at the parcel's rate;
--      * a parcel whose every line came back settles at ₹0 with nothing posted.
--    finance_snapshot_parcel() does the leaving-out; the poster refreshes the
--    snapshot just before posting. A snapshot already posted never changes.
--
-- 2. A CREDIT NOTE COULD EXCEED ITS INVOICE.
--    return_items_fill() spread the approved refund over the returned lines
--    whatever its size; the admin's approve prompt defaulted to the ORDER
--    total (delivery and kept items included). One returned ₹500 item could
--    get a ₹1,560 credit note. The app now caps the refund (features/refunds/
--    limit.ts); here each line's amount is also capped at what its invoice
--    charged for it — the line total less its share of the coupon — so a
--    credit note can never exceed its invoice line, whatever was refunded.
--
-- 3. THE EARNINGS CALCULATOR TOOK TCS FROM SELLERS WITH NO GSTIN.
--    finance_estimate() passed no TCS, so finance_breakdown() applied the
--    platform rate; a seller with no GSTIN has none withheld (Notification
--    37/2023, migration 102). The estimate now matches the real settlement.

begin;

-- 1a. The settlement snapshot leaves out lines a refunded return took back.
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

-- 1b. Only a return still in progress holds a parcel; the snapshot is
--     refreshed (refunded lines out) just before it posts.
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
       and coalesce(c.delivered_at, o.delivered_at) + make_interval(days => v_hold) < now()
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
      'Order ' || v_no || ' — delivered, return window over'
        || case when v_back > 0 then ' (' || v_back || ' returned item' || case when v_back = 1 then '' else 's' end || ' left out)' else '' end,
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
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function finance_post_eligible() from public, anon, authenticated;
revoke all on function finance_snapshot_parcel(uuid, uuid, jsonb) from public, anon, authenticated;

-- 2. A credit-note line never exceeds what its invoice charged for the line.
create or replace function return_items_fill(p_return_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_order_id uuid;
  v_refund   integer;
  v_items    uuid[];
  v_total    integer;
  v_factor   numeric;
begin
  select r.order_id, r.refund_amount, r.item_ids into v_order_id, v_refund, v_items
    from returns r where r.id = p_return_id;
  if v_order_id is null then return; end if;
  select coalesce(sum(oi.line_total), 0) into v_total
    from order_items oi
   where oi.order_id = v_order_id and (v_items is null or oi.id = any(v_items));
  if v_total <= 0 then return; end if;

  -- The share of each rupee the customer paid after the coupon (place_order's
  -- apportioning): a line's invoiced value is line_total × this.
  select case when o.subtotal > 0 then greatest(o.subtotal - o.discount, 0)::numeric / o.subtotal else 1 end
    into v_factor
    from orders o where o.id = v_order_id;

  insert into return_items (return_id, order_id, order_item_id, seller_id, qty, amount)
  select p_return_id, v_order_id, oi.id, oi.seller_id, oi.qty,
         least(
           case
             when v_refund is null then oi.line_total
             else round(v_refund::numeric * oi.line_total::numeric / v_total::numeric)::int
           end,
           round(oi.line_total::numeric * coalesce(v_factor, 1))::int
         )
    from order_items oi
   where oi.order_id = v_order_id
     and oi.seller_id is not null
     and (v_items is null or oi.id = any(v_items))
  on conflict (return_id, order_item_id) do nothing;
end;
$function$;
revoke all on function return_items_fill(uuid) from public, anon, authenticated;

-- 3. The earnings calculator: no TCS from a seller with no GSTIN.
create or replace function finance_estimate(p_seller_id uuid, p_price numeric, p_category_id uuid, p_shipping numeric, p_hsn text default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with r as (select * from gst_rate_for_sale(p_seller_id, p_hsn, p_price) limit 1)
  select finance_breakdown(
           jsonb_build_array(jsonb_build_object(
             'gross', p_price, 'qty', 1, 'category_id', p_category_id,
             'commission_pct', coalesce((select commission_pct from categories where id = p_category_id), 0),
             'gst_pct', (select rate_pct from r)
           )),
           p_shipping,
           -- Notification 37/2023 (102): nothing withheld from a seller with no GSTIN.
           case when p_seller_id is not null and seller_gstin(p_seller_id) is null then 0::numeric end,
           exists (select 1 from sellers where user_id = p_seller_id and nullif(trim(pan_number), '') is not null),
           finance_rules()
         )
         || jsonb_build_object(
              'commission_pct', coalesce((select commission_pct from categories where id = p_category_id), 0),
              'gst_pct', (select rate_pct from r),
              'gst_source', (select source from r),
              'rules', finance_rules()
            );
$$;
revoke all on function finance_estimate(uuid, numeric, uuid, numeric, text) from public, anon, authenticated;

commit;
