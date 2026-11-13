-- 115_tds_small_seller_exemption.sql
--
-- TDS on e-commerce sales (194-O; s.393 of the Income-tax Act 2025 from
-- 1 April 2026): no deduction for an e-commerce participant who is an
-- individual or HUF, has furnished a PAN, and whose gross sales through the
-- operator in the financial year do not exceed ₹5 lakh. It was never
-- applied — every seller with a PAN had 0.1% taken from the first rupee.
--
-- * Individual/HUF is read from the PAN itself: its 4th letter is P
--   (individual) or H (HUF). A seller with no PAN never qualifies (and is
--   still taken at the no-PAN rate).
-- * The year's sales are the seller's settlements POSTED to the ledger in the
--   India-time financial year (April–March), at their taxable value — the
--   same base TDS is taken on — plus the parcel being posted. Posting is when
--   TDS is deducted, so that is when it is decided (finance_post_eligible).
-- * Catch-up (the owner's choice, 2026-11-13: the exemption holds only if the
--   year's total stays within ₹5 lakh): the posting that takes a seller past
--   the threshold also deducts the TDS skipped earlier that year
--   (tds_catch_up_base records the taxable value it covered), and TDS applies
--   to everything after it.
-- * finance_settings.tds_exempt_threshold (₹5,00,000) holds the limit; 0
--   switches the exemption off.
-- * The product form's earnings estimate shows the exemption while it holds.
--
-- order_financial_snapshots.tds_exempt marks a settlement posted with no TDS
-- under the exemption, for the TDS return (Form 26Q / 140) — the admin TDS
-- report lists that taxable value per seller and month.

begin;

alter table finance_settings
  add column if not exists tds_exempt_threshold integer not null default 500000
    check (tds_exempt_threshold >= 0);

alter table order_financial_snapshots
  add column if not exists tds_exempt boolean not null default false,
  add column if not exists tds_catch_up_base numeric(12, 2) not null default 0;

-- The start of the India-time financial year that contains `p_at`.
create or replace function india_fy_start(p_at timestamptz default now())
returns timestamptz
language sql
stable
set search_path = public, pg_temp
as $$
  select (make_date(
            case when extract(month from (p_at at time zone 'Asia/Kolkata')) >= 4
                 then extract(year from (p_at at time zone 'Asia/Kolkata'))::int
                 else extract(year from (p_at at time zone 'Asia/Kolkata'))::int - 1 end,
            4, 1)::timestamp at time zone 'Asia/Kolkata');
$$;
revoke all on function india_fy_start(timestamptz) from public, anon, authenticated;

-- An individual or HUF with a PAN: the 4th letter of the PAN.
create or replace function seller_tds_small_eligible(p_seller_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select upper(trim(s.pan_number)) ~ '^[A-Z]{3}[PH][A-Z][0-9]{4}[A-Z]$'
      from sellers s where s.user_id = p_seller_id
  ), false);
$$;
revoke all on function seller_tds_small_eligible(uuid) from public, anon, authenticated;

-- The seller's taxable sales posted this financial year.
create or replace function seller_fy_posted_taxable(p_seller_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(f.taxable), 0)
    from order_financial_snapshots f
   where f.seller_id = p_seller_id and f.posted_at is not null and f.posted_at >= india_fy_start(now());
$$;
revoke all on function seller_fy_posted_taxable(uuid) from public, anon, authenticated;

-- Whether a further sale of `p_taxable` keeps the seller inside the exemption.
create or replace function seller_tds_exempt(p_seller_id uuid, p_taxable numeric)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select seller_tds_small_eligible(p_seller_id)
     and (select tds_exempt_threshold from finance_settings where id = 1) > 0
     and seller_fy_posted_taxable(p_seller_id) + coalesce(p_taxable, 0)
         <= (select tds_exempt_threshold from finance_settings where id = 1);
$$;
revoke all on function seller_tds_exempt(uuid, numeric) from public, anon, authenticated;

-- The poster decides each settlement's TDS as it posts (from 114's).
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
  v_extra  numeric;
  v_base   numeric;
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

    -- TDS small-seller exemption (115), decided now — when TDS is deducted.
    if s.taxable > 0 and s.tds > 0 and seller_tds_exempt(s.seller_id, s.taxable) then
      -- Within ₹5 lakh this financial year: no TDS on this settlement.
      update order_financial_snapshots
         set settlement = settlement + tds, tds = 0, tds_exempt = true
       where order_id = s.order_id and seller_id = s.seller_id;
    elsif s.taxable > 0 and seller_tds_small_eligible(s.seller_id) then
      -- Past it: catch up the TDS skipped earlier this year, once.
      select coalesce(sum(f.taxable) filter (where f.tds_exempt), 0) - coalesce(sum(f.tds_catch_up_base), 0)
        into v_base
        from order_financial_snapshots f
       where f.seller_id = s.seller_id and f.posted_at is not null and f.posted_at >= india_fy_start(now());
      if v_base > 0 then
        v_extra := round(v_base * s.tds_pct / 100, 2);
        update order_financial_snapshots
           set tds = tds + v_extra, settlement = settlement - v_extra, tds_catch_up_base = v_base
         where order_id = s.order_id and seller_id = s.seller_id;
      end if;
    end if;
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

-- The earnings calculator shows the exemption while it holds (from 110's).
create or replace function finance_estimate(p_seller_id uuid, p_price numeric, p_category_id uuid, p_shipping numeric, p_hsn text default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with r as (select * from gst_rate_for_sale(p_seller_id, p_hsn, p_price) limit 1),
  b as (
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
         ) as j
  )
  -- The small-seller TDS exemption (115) while this sale would keep the
  -- seller within it this financial year.
  select case
           when p_seller_id is not null and seller_tds_exempt(p_seller_id, (b.j->>'taxable')::numeric)
             then b.j || jsonb_build_object(
                    'tds', 0,
                    'settlement', (b.j->>'settlement')::numeric + (b.j->>'tds')::numeric,
                    'tds_exempt', true)
           else b.j
         end
         || jsonb_build_object(
              'commission_pct', coalesce((select commission_pct from categories where id = p_category_id), 0),
              'gst_pct', (select rate_pct from r),
              'gst_source', (select source from r),
              'rules', finance_rules()
            )
    from b;
$$;
revoke all on function finance_estimate(uuid, numeric, uuid, numeric, text) from public, anon, authenticated;

commit;
