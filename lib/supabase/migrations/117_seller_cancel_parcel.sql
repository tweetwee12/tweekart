-- 117_seller_cancel_parcel.sql
--
-- A seller can cancel their own part of an order — until it is booked with
-- the courier (the same point the customer's own cancel stops, 094) — with a
-- reason. Before this, a seller could only Accept: an order they could not
-- fill sat until an admin overrode it.
--
-- seller_cancel_consignment(order, seller, reason) does the database half in
-- one transaction:
--   * the order must be live (not awaiting payment, cancelled or rejected),
--     the seller's parcel placed or confirmed, and no live courier booking on
--     it ('courier_booked' otherwise — cancel the booking first);
--   * that seller's lines go back to stock (restore_parcel_stock), and only
--     theirs;
--   * the parcel becomes 'cancelled', stamped cancelled_by 'seller', the
--     reason and the time; its lines follow (067's trigger) and the order's
--     status rolls up from the parcels still live;
--   * when no live parcel is left, the order itself is cancelled — the
--     roll-up (067) stops when every parcel is cancelled, so it would have
--     stayed "placed" — which also releases its coupon (111).
-- The refund of what the customer paid for that parcel (prepaid) is the
-- app's half (features/orders/sellerCancel.ts), through Razorpay.
--
-- restore_order_stock() now skips lines already cancelled: a parcel the
-- seller cancelled has had its stock back, and the customer cancelling the
-- rest of the order (customer_cancel_order) would otherwise return it twice.
-- Every caller restores before it cancels, so nothing else changes.

begin;

alter table order_consignments
  add column if not exists cancelled_by text
    check (cancelled_by is null or cancelled_by in ('seller', 'customer', 'admin', 'system')),
  add column if not exists cancel_reason text,
  add column if not exists cancelled_at timestamptz;

create or replace function restore_order_stock(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Variant lines: back to the variant; the sync trigger rolls the product up.
  -- Lines already cancelled (their parcel was cancelled on its own, 117) have
  -- had their stock back.
  update product_variants pv
     set stock = pv.stock + t.qty
    from (select variant_id, sum(qty)::int as qty
            from order_items
           where order_id = p_order_id and variant_id is not null and fulfilment_status <> 'cancelled'
           group by variant_id) t
   where pv.id = t.variant_id;

  -- Plain lines: back to the product.
  update products p
     set stock = p.stock + t.qty
    from (select product_id, sum(qty)::int as qty
            from order_items
           where order_id = p_order_id and variant_id is null and fulfilment_status <> 'cancelled'
           group by product_id) t
   where p.id = t.product_id;
end;
$$;
revoke all on function restore_order_stock(uuid) from public, anon, authenticated;

-- One seller's lines of an order back to stock.
create or replace function restore_parcel_stock(p_order_id uuid, p_seller_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update product_variants pv
     set stock = pv.stock + t.qty
    from (select variant_id, sum(qty)::int as qty
            from order_items
           where order_id = p_order_id and seller_id = p_seller_id and variant_id is not null and fulfilment_status <> 'cancelled'
           group by variant_id) t
   where pv.id = t.variant_id;

  update products p
     set stock = p.stock + t.qty
    from (select product_id, sum(qty)::int as qty
            from order_items
           where order_id = p_order_id and seller_id = p_seller_id and variant_id is null and fulfilment_status <> 'cancelled'
           group by product_id) t
   where p.id = t.product_id;
end;
$$;
revoke all on function restore_parcel_stock(uuid, uuid) from public, anon, authenticated;

create or replace function seller_cancel_consignment(p_order_id uuid, p_seller_id uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order  order_status;
  v_parcel text;
  v_live   int;
begin
  if coalesce(trim(p_reason), '') = '' then return 'reason_required'; end if;

  -- Order first, then parcel (the lock order every writer uses); a seller
  -- with no parcel in it learns nothing more about the order than not_found.
  select status into v_order from orders where id = p_order_id for update;
  if not found then return 'not_found'; end if;
  select status into v_parcel from order_consignments
   where order_id = p_order_id and seller_id = p_seller_id for update;
  if not found then return 'not_found'; end if;

  if v_order in ('pending_payment', 'cancelled', 'rejected') then return 'not_cancellable'; end if;
  if v_parcel not in ('placed', 'confirmed') then return 'not_cancellable'; end if;

  if exists (select 1 from order_shipments
              where order_id = p_order_id and seller_id = p_seller_id and status <> 'cancelled') then
    return 'courier_booked';
  end if;

  perform restore_parcel_stock(p_order_id, p_seller_id);

  update order_consignments
     set status = 'cancelled', cancelled_by = 'seller', cancel_reason = trim(p_reason), cancelled_at = now()
   where order_id = p_order_id and seller_id = p_seller_id;

  select count(*) into v_live from order_consignments where order_id = p_order_id and status <> 'cancelled';
  if v_live = 0 then
    update orders set status = 'cancelled', expires_at = null where id = p_order_id;
  end if;

  return 'ok';
end;
$$;
revoke all on function seller_cancel_consignment(uuid, uuid, text) from public, anon, authenticated;

-- Sales reports (097/111): a line whose parcel was cancelled on its own is not
-- a sale — the admin Sales page, the GST execution sheet and the "cancelled"
-- figure all read is_sale/order_status from here. Otherwise 111's definition,
-- unchanged.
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
           oi.commission_amount, oi.net_to_seller, oi.fulfilment_status::text as fulfilment_status,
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
      -- 117: a parcel its seller cancelled is not a sale, though the rest of
      -- the order is; its lines read as cancelled.
      (o.raw_status not in ('pending_payment', 'cancelled', 'rejected')
         and coalesce(l.fulfilment_status, '') <> 'cancelled') as is_sale,
      case when coalesce(l.fulfilment_status, '') = 'cancelled' and o.raw_status not in ('pending_payment', 'rejected')
           then 'cancelled' else o.raw_status end as order_status,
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
