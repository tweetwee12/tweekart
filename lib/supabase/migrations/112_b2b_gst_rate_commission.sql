-- 112_b2b_gst_rate_commission.sql
--
-- B2B orders (Tweekart is the supplier of record — lib/company.ts) get the two
-- things B2C has had since 083/103:
--
-- 1. GST AT EACH PRODUCT'S OWN RATE, FROZEN ON THE LINE.
--    place_b2b_order() (044) extracts tax at a flat 18% from every line. Each
--    b2b_order_items row is now stamped on insert with gst_rate_pct +
--    gst_rate_source from gst_rate_for_sale(NULL, hsn, unit price): the
--    seller's GST status is skipped (Tweekart, not the seller, invoices a B2B
--    sale), so the rate is the HSN price slab, the HSN's admin rate, else
--    finance_settings.product_gst_pct (18) — with no rates loaded, exactly
--    what it was. The HSN is frozen on the line too (b2b_order_items.hsn_code)
--    so a later HSN fix cannot rewrite an issued invoice. b2b_orders.tax is
--    recomputed from the lines once they land (place_b2b_order still writes a
--    flat figure first, as place_order does). Never recomputed afterwards.
--
-- 2. COMMISSION ON THE GST-EXCLUSIVE VALUE.
--    The owner's rule since 2026-09-26 (083, finance_settings.commission_basis
--    = 'exclusive') was applied to B2C lines only; B2B still took commission
--    on the GST-inclusive price. B2B lines now get the same trigger, at their
--    own rate. net_to_seller = line total − commission, as before.
--
-- 3. The GST execution sheet's B2B rows take the lines' effective rate, as
--    B2C rows do (admin_sales_execution, from 104).
--
-- 4. b2b_gst_rates_for_lines(): the rate each B2B cart line will be stamped
--    with, for the cart's GST preview.
--
-- Lines from before 112 keep NULL and read as 18%, as B2C's pre-103 lines do.

begin;

alter table b2b_order_items
  add column if not exists gst_rate_pct numeric(5, 2)
    check (gst_rate_pct is null or (gst_rate_pct >= 0 and gst_rate_pct <= 40)),
  add column if not exists gst_rate_source text,
  add column if not exists hsn_code text;

-- 1. Rate (and HSN) stamped on insert. Named to fire before the commission
--    trigger below (BEFORE triggers run in name order), which needs the rate.
create or replace function b2b_order_items_gst_rate()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_hsn text;
  r     record;
begin
  if new.hsn_code is null then
    select p.hsn_code into v_hsn from products p where p.id = new.product_id;
    new.hsn_code := v_hsn;
  end if;
  if new.gst_rate_pct is null then
    -- NULL seller: Tweekart is the supplier, so the seller's own GST status
    -- (no GSTIN, composition) does not decide a B2B line's rate.
    select * into r from gst_rate_for_sale(null, new.hsn_code, new.unit_price);
    new.gst_rate_pct := r.rate_pct;
    new.gst_rate_source := r.source;
  end if;
  return new;
end;
$$;
drop trigger if exists b2b_order_items_a_gst_rate on b2b_order_items;
create trigger b2b_order_items_a_gst_rate
  before insert on b2b_order_items
  for each row execute function b2b_order_items_gst_rate();
revoke all on function b2b_order_items_gst_rate() from public, anon, authenticated;

-- 2. Commission on the GST-exclusive value, at the line's own rate.
create or replace function b2b_order_items_commission_basis()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare s finance_settings;
begin
  select * into s from finance_settings where id = 1;
  if s.commission_basis = 'exclusive' and new.commission_pct is not null then
    new.commission_amount := round((new.line_total / (1 + coalesce(new.gst_rate_pct, s.product_gst_pct) / 100)) * new.commission_pct / 100)::int;
    new.net_to_seller := new.line_total - new.commission_amount;
  end if;
  return new;
end;
$$;
drop trigger if exists b2b_order_items_b_commission_basis on b2b_order_items;
create trigger b2b_order_items_b_commission_basis
  before insert on b2b_order_items
  for each row execute function b2b_order_items_commission_basis();
revoke all on function b2b_order_items_commission_basis() from public, anon, authenticated;

-- 1b. The order's GST, summed over its lines at their rates.
create or replace function b2b_order_recompute_tax(p_order_id uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update b2b_orders bo
     set tax = coalesce((
           select round(sum(bi.line_total::numeric * bi.gst_rate_pct / (100 + bi.gst_rate_pct)))::int
             from b2b_order_items bi
            where bi.order_id = bo.id
           having count(*) = count(bi.gst_rate_pct)
         ), bo.tax)
   where bo.id = p_order_id;
$$;
revoke all on function b2b_order_recompute_tax(uuid) from public, anon, authenticated;

create or replace function b2b_order_items_order_tax()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform b2b_order_recompute_tax(new.order_id);
  return new;
end;
$$;
drop trigger if exists b2b_order_items_order_tax on b2b_order_items;
create trigger b2b_order_items_order_tax
  after insert on b2b_order_items
  for each row execute function b2b_order_items_order_tax();
revoke all on function b2b_order_items_order_tax() from public, anon, authenticated;

-- 4. The cart preview: [{product_id, unit_price}] → [{..., rate_pct, source}], in order.
create or replace function b2b_gst_rates_for_lines(p_lines jsonb)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'product_id', l.v->>'product_id',
           'unit_price', (l.v->>'unit_price')::numeric,
           'rate_pct', r.rate_pct,
           'source', r.source) order by l.n), '[]'::jsonb)
    from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) with ordinality as l(v, n)
    left join products p on p.id = (l.v->>'product_id')::uuid
    left join lateral gst_rate_for_sale(null, p.hsn_code, (l.v->>'unit_price')::numeric) r on true;
$$;
revoke all on function b2b_gst_rates_for_lines(jsonb) from public, anon, authenticated;

-- 3. Execution sheet: B2B rows at their lines' effective rate.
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
           s.seller_code, s.business_name, seller_gstin(pa.seller_id) as seller_gstin,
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
             -- No GSTIN, or a composition taxpayer: a bill of supply, no GST at all —
             -- whatever the order lines say (pre-103 lines read as 18%).
             when pa.channel = 'b2c' and (
               seller_gstin(pa.seller_id) is null
               or exists (select 1 from gstin_lookups gl
                           where gl.gstin = seller_gstin(pa.seller_id) and gl.taxpayer_type ~* 'composition')
             ) then 0
             when pa.channel = 'b2c' then coalesce((
               select round((sum(oi.line_total)::numeric
                             / nullif(sum(oi.line_total::numeric / (1 + coalesce(oi.gst_rate_pct, 18) / 100)), 0) - 1) * 100, 4)
                 from order_items oi
                where oi.order_id = pa.order_id and oi.seller_id = pa.seller_id
             ), nullif(f.rules->>'product_gst_pct', '')::numeric)
             -- B2B (112): Tweekart supplies; the lines' own frozen rates, the
             -- same effective-rate formula. Pre-112 lines read as 18%.
             when pa.channel = 'b2b' then coalesce((
               select round((sum(bi.line_total)::numeric
                             / nullif(sum(bi.line_total::numeric / (1 + coalesce(bi.gst_rate_pct, 18) / 100)), 0) - 1) * 100, 4)
                 from b2b_order_items bi
                where bi.order_id = pa.order_id and bi.seller_id = pa.seller_id
             ), 18)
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
