-- 104_execution_sheet_bill_of_supply.sql
--
-- The GST execution sheet (098, rate per parcel from 103) agreed with the
-- invoices for every seller except two kinds:
--   * a seller with no GSTIN, or a composition taxpayer, issues a BILL OF
--     SUPPLY (102) — no GST — yet their orders from before 103 carry no line
--     rate and were read as 18%, so the sheet split GST the invoice never
--     charged. Their parcels are now 0%, whatever the lines say.
--   * the seller GSTIN came from sellers.gst_number only; it now uses
--     seller_gstin() (the approved application as fallback), like everything
--     else since 102.
-- Read-only report; nothing else changes.

begin;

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
