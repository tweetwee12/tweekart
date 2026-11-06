-- 103_gst_rate_per_line.sql
--
-- GST at the product's own rate, frozen on each order line, instead of one
-- flat 18% everywhere (lib/pricing GST_RATE, finance_settings.product_gst_pct,
-- the 1.18 in the TCS stamp).
--
-- WHERE A LINE'S RATE COMES FROM — gst_rate_for_sale(seller, hsn, unit price):
--   1. A seller with no GSTIN, or a composition taxpayer, charges no GST at
--      all: 0% (Notifications 37/2023 and 36/2023; migration 102 gives them a
--      bill of supply).
--   2. A price slab on the HSN (gst_price_slabs, longest prefix): GST 2.0's
--      apparel/footwear rule — up to Rs 2,500 per piece 5%, above it 18%. The
--      threshold is on the value BEFORE tax; prices are GST-inclusive, so the
--      test is done at the lower rate (price / 1.05 <= 2,500). Verify with a CA.
--   3. The HSN's admin-set rate (gst_rate_for_hsn, migration 076: exact code →
--      nearest rated ancestor → chapter default).
--   4. Unknown: finance_settings.product_gst_pct (18) — exactly what every line
--      got before this migration. So with no rates loaded nothing changes for a
--      registered seller; loading CA-confirmed rates is a separate step
--      (docs/gst/hsn-rates-proposed.csv).
--
-- The rate is stamped on order_items when the line is inserted and never
-- recomputed: a later rate change must not rewrite an invoice already issued.
-- Lines from before this migration keep NULL and are read as 18%.
--
-- Everything downstream reads the line's rate: the order's GST (orders.tax),
-- commission on the GST-exclusive value, TCS, the finance snapshot (taxable
-- value, TDS), and the GST execution sheet.

begin;

-- 1. Price slabs -------------------------------------------------------------
create table if not exists gst_price_slabs (
  hsn_prefix        text primary key check (hsn_prefix ~ '^[0-9]{2,8}$'),
  -- Taxable value per piece/pair, before GST, in rupees.
  threshold         numeric(12, 2) not null check (threshold > 0),
  rate_at_or_below  numeric(5, 2) not null check (rate_at_or_below >= 0 and rate_at_or_below <= 40),
  rate_above        numeric(5, 2) not null check (rate_above >= 0 and rate_above <= 40),
  note              text,
  updated_at        timestamptz not null default now(),
  updated_by        uuid
);
alter table gst_price_slabs enable row level security;
revoke all on gst_price_slabs from anon, authenticated;

-- 2. The rate, frozen per line ----------------------------------------------
alter table order_items
  add column if not exists gst_rate_pct numeric(5, 2)
    check (gst_rate_pct is null or (gst_rate_pct >= 0 and gst_rate_pct <= 40)),
  -- unregistered | composition | slab | hsn_code | hsn_parent | hsn_chapter | default
  add column if not exists gst_rate_source text;

-- 3. The rate of one sale ----------------------------------------------------
create or replace function gst_rate_for_sale(p_seller_id uuid, p_hsn text, p_unit_price numeric)
returns table (rate_pct numeric, source text)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_gstin text;
  v_code  text := regexp_replace(coalesce(p_hsn, ''), '\D', '', 'g');
  v_slab  gst_price_slabs;
  v_rate  numeric;
  v_src   text;
begin
  if p_seller_id is not null then
    v_gstin := seller_gstin(p_seller_id);
    if v_gstin is null then
      return query select 0::numeric, 'unregistered'::text;
      return;
    end if;
    if exists (select 1 from gstin_lookups l where l.gstin = v_gstin and l.taxpayer_type ~* 'composition') then
      return query select 0::numeric, 'composition'::text;
      return;
    end if;
  end if;

  if length(v_code) >= 2 then
    select * into v_slab
      from gst_price_slabs s
     where v_code like s.hsn_prefix || '%'
     order by length(s.hsn_prefix) desc
     limit 1;
    if found then
      if coalesce(p_unit_price, 0) / (1 + v_slab.rate_at_or_below / 100) <= v_slab.threshold then
        return query select v_slab.rate_at_or_below, 'slab'::text;
      else
        return query select v_slab.rate_above, 'slab'::text;
      end if;
      return;
    end if;

    select g.rate_pct, g.source into v_rate, v_src from gst_rate_for_hsn(v_code) g limit 1;
    if v_rate is not null then
      return query select v_rate, ('hsn_' || v_src)::text;
      return;
    end if;
  end if;

  return query select (select product_gst_pct from finance_settings where id = 1), 'default'::text;
end;
$$;
revoke all on function gst_rate_for_sale(uuid, text, numeric) from public, anon, authenticated;

-- For the checkout preview: the rate each basket line will be stamped with.
-- p_lines: [{product_id, unit_price}] → [{product_id, unit_price, rate_pct, source}]
create or replace function gst_rates_for_lines(p_lines jsonb)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  -- In the order the lines were given: the caller matches them up by position.
  select coalesce(jsonb_agg(jsonb_build_object(
           'product_id', l.v->>'product_id',
           'unit_price', (l.v->>'unit_price')::numeric,
           'rate_pct', r.rate_pct,
           'source', r.source) order by l.n), '[]'::jsonb)
    from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) with ordinality as l(v, n)
    left join products p on p.id = (l.v->>'product_id')::uuid
    left join lateral gst_rate_for_sale(p.seller_id, p.hsn_code, (l.v->>'unit_price')::numeric) r on true;
$$;
revoke all on function gst_rates_for_lines(jsonb) from public, anon, authenticated;

-- 4. Stamp it on insert. Named to fire before order_items_commission_basis
--    (BEFORE triggers run in name order), which needs it.
create or replace function order_items_gst_rate()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_hsn    text;
  v_seller uuid;
  r        record;
begin
  if new.gst_rate_pct is null then
    select p.hsn_code, p.seller_id into v_hsn, v_seller from products p where p.id = new.product_id;
    select * into r from gst_rate_for_sale(coalesce(new.seller_id, v_seller), v_hsn, new.unit_price);
    new.gst_rate_pct := r.rate_pct;
    new.gst_rate_source := r.source;
  end if;
  return new;
end;
$$;
drop trigger if exists order_items_a_gst_rate on order_items;
create trigger order_items_a_gst_rate
  before insert on order_items
  for each row execute function order_items_gst_rate();

-- 5. Commission on the GST-exclusive value, at the line's own rate -------------
create or replace function order_items_commission_basis()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare s finance_settings;
begin
  select * into s from finance_settings where id = 1;
  if s.commission_basis = 'exclusive' and new.commission_pct is not null then
    new.commission_amount := round((new.line_total / (1 + coalesce(new.gst_rate_pct, s.product_gst_pct) / 100)) * new.commission_pct / 100)::int;
    new.net_to_seller := new.line_total - new.commission_amount;
  end if;
  return new;
end;
$function$;

-- 6. The order's GST, summed over its lines ----------------------------------
-- place_order still writes a flat 18% figure; this replaces it once the lines
-- land, apportioning the coupon discount by value as place_order does. The
-- delivery charge carries no GST here, as before.
create or replace function order_recompute_tax(p_order_id uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update orders o
     set tax = coalesce((
           select round(
                    sum(oi.line_total::numeric * oi.gst_rate_pct / (100 + oi.gst_rate_pct))
                    * case when o.subtotal > 0 then greatest(o.subtotal - o.discount, 0)::numeric / o.subtotal else 1 end
                  )::int
             from order_items oi
            where oi.order_id = o.id
            having count(*) = count(oi.gst_rate_pct)
         ), o.tax)
   where o.id = p_order_id;
$$;
revoke all on function order_recompute_tax(uuid) from public, anon, authenticated;

create or replace function order_items_order_tax()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform order_recompute_tax(new.order_id);
  return new;
end;
$$;
drop trigger if exists order_items_b_order_tax on order_items;
create trigger order_items_b_order_tax
  after insert on order_items
  for each row execute function order_items_order_tax();

-- 7. TCS on the taxable value at each line's rate (102's stamp otherwise) -------
create or replace function order_consignment_stamp_tcs(p_order_id uuid, p_seller_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_taxable    numeric(12, 2);
  v_rate       numeric(6, 4);
  v_placed     timestamptz;
begin
  select round(coalesce(sum(oi.line_total::numeric / (1 + coalesce(oi.gst_rate_pct, 18) / 100)), 0), 2)
    into v_taxable
    from order_items oi
   where oi.order_id = p_order_id and oi.seller_id = p_seller_id;

  select coalesce(o.placed_at, o.created_at) into v_placed from orders o where o.id = p_order_id;

  -- Notification 15/2024: 1% before 10 July 2024, 0.5% from it.
  v_rate := case when coalesce(v_placed, now()) >= timestamptz '2024-07-10 00:00:00+00'
                 then 0.0050 else 0.0100 end;

  -- Notification 37/2023: no TCS on a supplier with no GSTIN (migration 102).
  if seller_gstin(p_seller_id) is null then v_rate := 0; end if;

  update order_consignments
     set tcs_taxable_value = v_taxable,
         tcs_rate          = v_rate,
         tcs_amount        = round(v_taxable * v_rate, 2)
   where order_id = p_order_id and seller_id = p_seller_id;
end;
$function$;

-- 8. The finance calculation, per line ------------------------------------------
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
    v_lines := v_lines || jsonb_build_object(
      'gross', lg, 'taxable', lt, 'gst_pct', lp, 'qty', coalesce((l->>'qty')::int, 1),
      'commission_pct', coalesce((l->>'commission_pct')::numeric, 0), 'commission', lc, 'platform_fee', lf,
      'category_id', l->>'category_id', 'name', l->>'name'
    );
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
  v_ship     numeric;
  v_tcs      numeric;
  v_pan      boolean;
  b          jsonb;
begin
  select * into v_existing from order_financial_snapshots where order_id = p_order_id and seller_id = p_seller_id;
  if found and v_existing.posted_at is not null then return; end if;  -- final once posted
  v_rules := coalesce(v_existing.rules, p_rules, finance_rules(coalesce((select placed_at from orders where id = p_order_id), now())));

  select coalesce(jsonb_agg(jsonb_build_object(
           'gross', oi.line_total, 'qty', oi.qty, 'commission_pct', coalesce(oi.commission_pct, 0),
           'gst_pct', oi.gst_rate_pct,
           'category_id', p.category_id, 'name', oi.name) order by oi.id), '[]'::jsonb)
    into v_lines
    from order_items oi
    left join products p on p.id = oi.product_id
   where oi.order_id = p_order_id and oi.seller_id = p_seller_id;
  if jsonb_array_length(v_lines) = 0 then return; end if;

  select case when c.seller_pays_shipping then c.seller_shipping_charge else 0 end, c.tcs_amount
    into v_ship, v_tcs
    from order_consignments c where c.order_id = p_order_id and c.seller_id = p_seller_id;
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

-- The product form's earnings calculator, at the rate the listing will carry.
drop function if exists finance_estimate(uuid, numeric, uuid, numeric);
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
           null,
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


-- 9. GST execution sheet (098): each parcel's effective rate from its lines.
create or replace function admin_sales_execution(p jsonb, p_limit int, p_offset int)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with l as (select * from sales_lines_filtered(p)),
  parcel as (
    select channel, order_id, seller_id,
           max(order_no) as order_no,
           max(sold_at) as sold_at,
           max(customer_id::text)::uuid as customer_id,
           max(customer_name) as customer_name,
           max(payment_method) as payment_method,
           max(order_status) as order_status,
           sum(qty)::int as qty,
           sum(gross) as gross,
           sum(discount) as discount,
           sum(refund) as refund
      from l
     group by channel, order_id, seller_id
  ),
  x as (
    select pa.*,
           s.seller_code, s.business_name, s.gst_number as seller_gstin,
           s.pickup_line1, s.pickup_city, s.pickup_state, s.pickup_pincode,
           sa.pickup_address as business_address,
           coalesce(o.address_snapshot, bo.address_snapshot) as address,
           up.gst_number as buyer_gstin,
           case
             when pa.channel = 'b2c' then coalesce(c.delivery_fee, 0)::numeric
             else coalesce(bo.delivery_fee * pa.gross / nullif(bt.gross, 0), 0)
           end as delivery_fee,
           c.fee_source,
           c.courier_quote,
           coalesce(c.delivered_at, o.delivered_at, bo.delivered_at) as delivered_at,
           case
             -- The parcel's EFFECTIVE GST rate from its lines' own rates (103):
             -- total value / total taxable value - 1. Equals the plain rate when
             -- every line shares one, and reproduces the exact GST of a mixed parcel.
             when pa.channel = 'b2c' then coalesce((
               select round((sum(oi.line_total)::numeric
                             / nullif(sum(oi.line_total::numeric / (1 + coalesce(oi.gst_rate_pct, 18) / 100)), 0) - 1) * 100, 4)
                 from order_items oi
                where oi.order_id = pa.order_id and oi.seller_id = pa.seller_id
             ), nullif(f.rules->>'product_gst_pct', '')::numeric)
             else nullif(f.rules->>'product_gst_pct', '')::numeric
           end as rate_pct
      from parcel pa
      left join sellers s on s.user_id = pa.seller_id
      left join seller_applications sa on sa.user_id = pa.seller_id
      left join orders o on pa.channel = 'b2c' and o.id = pa.order_id
      left join b2b_orders bo on pa.channel = 'b2b' and bo.id = pa.order_id
      left join lateral (
        select sum(bi.line_total)::numeric as gross from b2b_order_items bi where bi.order_id = pa.order_id
      ) bt on pa.channel = 'b2b'
      left join order_consignments c on pa.channel = 'b2c' and c.order_id = pa.order_id and c.seller_id = pa.seller_id
      left join order_financial_snapshots f on pa.channel = 'b2c' and f.order_id = pa.order_id and f.seller_id = pa.seller_id
      left join user_profiles up on up.user_id = pa.customer_id
  ),
  page as (
    select * from x
     order by sold_at desc, order_no, seller_id
     limit greatest(1, least(coalesce(p_limit, 25), 10000)) offset greatest(0, coalesce(p_offset, 0))
  )
  select jsonb_build_object(
    'total', (select count(*) from x),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'channel', channel, 'order_id', order_id, 'order_no', order_no, 'sold_at', sold_at,
        'order_status', order_status, 'payment_method', payment_method, 'qty', qty,
        'seller_id', seller_id, 'seller_code', seller_code, 'seller_name', business_name, 'seller_gstin', seller_gstin,
        'business_address', business_address,
        'pickup', jsonb_build_object('line1', pickup_line1, 'city', pickup_city, 'state', pickup_state, 'pincode', pickup_pincode),
        'customer_id', customer_id, 'customer_name', customer_name, 'buyer_gstin', buyer_gstin, 'address', address,
        'gross', round(gross, 2), 'discount', round(discount, 2), 'refund', round(refund, 2),
        'delivery_fee', round(delivery_fee, 2), 'fee_source', fee_source, 'courier_quote', courier_quote,
        'delivered_at', delivered_at, 'rate_pct', rate_pct
      ) order by sold_at desc, order_no, seller_id) from page), '[]'::jsonb)
  );
$$;

revoke all on function admin_sales_execution(jsonb, int, int) from public, anon, authenticated;

commit;
