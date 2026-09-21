-- Per-seller parcels, and delivery charged at the courier's rate.
--
-- 1. One order, several parcels. A marketplace order with items from three
--    sellers is three boxes leaving three pickup addresses (064/065). Until now
--    it had ONE status, so the first seller to press "Mark as shipped" marked
--    every seller's items shipped — the others could then no longer book a
--    courier, and the customer saw "Shipped" for boxes nobody had packed.
--    order_consignments gives each (order, seller) its own fulfilment status,
--    dates and delivery charge. orders.status becomes the roll-up: the status of
--    the least advanced parcel, and Delivered only once every parcel is.
--
-- 2. The customer pays what the courier charges. The flat ₹49 / free over ₹999
--    is replaced by the courier rate for each parcel, quoted by the server from
--    the seller's pickup pincode to the delivery pincode and passed in as
--    p_delivery. Rules (decided 2026-09-17):
--      - no free-delivery threshold;
--      - a parcel with no quotable rate is charged a flat ₹49;
--      - a listing marked free_delivery ships at the SELLER's cost: the
--        customer pays nothing for that parcel and the courier charge is
--        deducted from that seller's payout;
--      - a free-shipping coupon waives the customer's charge; the platform pays.
--    With p_delivery null the functions keep the old flat pricing, so code that
--    predates this migration keeps working until it is redeployed.
--
-- ORDER OF OPERATIONS: apply this BEFORE deploying the code that passes
-- p_delivery (that code calls the new signature), and before 066. Execute
-- grants are left to 066 on purpose — revoking them here would break the
-- currently deployed checkout, which still calls these functions as the
-- signed-in user.

-- ---------------------------------------------------------------------------
-- Parcels
-- ---------------------------------------------------------------------------

create table if not exists order_consignments (
  order_id uuid not null references orders(id) on delete cascade,
  seller_id uuid not null,
  status text not null default 'placed'
    check (status in ('placed', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled')),
  -- What the customer was charged for this parcel. Sums to orders.delivery_fee.
  delivery_fee int not null default 0 check (delivery_fee >= 0),
  -- The courier rate quoted at checkout, whole rupees. Null when none could be had.
  courier_quote int check (courier_quote >= 0),
  -- courier: customer pays the quote · flat: no quote, flat ₹49 · seller: the
  -- seller pays · coupon: a free-shipping coupon, the platform pays · legacy:
  -- priced by the pre-067 flat rule.
  fee_source text not null default 'legacy'
    check (fee_source in ('courier', 'flat', 'seller', 'coupon', 'legacy')),
  seller_pays_shipping boolean not null default false,
  -- Deducted from the seller's payout. Estimated from the checkout quote, then
  -- set to the booking-time rate when the courier is booked.
  seller_shipping_charge int not null default 0 check (seller_shipping_charge >= 0),
  shipped_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (order_id, seller_id)
);

create index if not exists idx_order_consignments_seller on order_consignments (seller_id, status);

alter table order_consignments enable row level security;
revoke all on order_consignments from anon, authenticated;

-- The seller's status, copied onto their order lines so every seller query that
-- starts from order_items can filter on it without another join.
alter table order_items add column if not exists fulfilment_status text not null default 'placed';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'order_items_fulfilment_status_check') then
    alter table order_items add constraint order_items_fulfilment_status_check
      check (fulfilment_status in ('placed', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'));
  end if;
end $$;

-- Backfill: one parcel per seller on every existing order, at the order's own
-- status. The old flat fee is carried on the first parcel, so parcel fees still
-- add up to what the customer paid.
insert into order_consignments (order_id, seller_id, status, delivery_fee, fee_source, shipped_at, delivered_at, created_at)
select o.id,
       s.seller_id,
       case
         when o.status::text in ('placed', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled') then o.status::text
         when o.status::text = 'rejected' then 'cancelled'
         else 'placed'
       end,
       case when s.rn = 1 then o.delivery_fee else 0 end,
       'legacy',
       case when o.status::text in ('shipped', 'delivered') then coalesce(o.delivered_at, o.placed_at) end,
       case when o.status::text = 'delivered' then o.delivered_at end,
       o.created_at
  from orders o
  join lateral (
    select x.seller_id, row_number() over (order by x.seller_id) as rn
      from (
        select distinct coalesce(oi.seller_id, p.seller_id) as seller_id
          from order_items oi
          left join products p on p.id = oi.product_id
         where oi.order_id = o.id
      ) x
     where x.seller_id is not null
  ) s on true
on conflict (order_id, seller_id) do nothing;

update order_items oi
   set fulfilment_status = c.status
  from order_consignments c
 where c.order_id = oi.order_id
   and c.seller_id = oi.seller_id
   and oi.fulfilment_status is distinct from c.status;

-- ---------------------------------------------------------------------------
-- Keeping orders and parcels in step
-- ---------------------------------------------------------------------------

-- The order's status is its least advanced live parcel's status.
create or replace function rollup_order_fulfilment(p_order_id uuid)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  c_steps constant text[] := array['placed', 'confirmed', 'packed', 'shipped', 'delivered'];
  v_status text;
  v_min int;
  v_delivered_at timestamptz;
  v_next text;
begin
  select status::text into v_status from orders where id = p_order_id for update;
  -- Payment and cancellation belong to the order itself, not its parcels.
  if v_status is null or not (v_status = any (c_steps)) then
    return;
  end if;

  select min(array_position(c_steps, c.status)), max(c.delivered_at)
    into v_min, v_delivered_at
    from order_consignments c
   where c.order_id = p_order_id
     and c.status <> 'cancelled';
  if v_min is null then
    return;
  end if;

  v_next := c_steps[v_min];
  if v_next <> v_status then
    -- Marks this update as a roll-up, so orders_sync_consignments does not
    -- push the order's new status back down onto the parcels.
    perform set_config('tweekart.fulfilment_rollup', 'on', true);
    update orders
       set status = v_next::order_status,
           delivered_at = case when v_next = 'delivered' then coalesce(delivered_at, v_delivered_at, now()) else delivered_at end
     where id = p_order_id;
    perform set_config('tweekart.fulfilment_rollup', 'off', true);
  end if;
end;
$$;

create or replace function order_consignments_stamp()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status in ('shipped', 'delivered') then
      new.shipped_at := coalesce(new.shipped_at, now());
    end if;
    if new.status = 'delivered' then
      new.delivered_at := coalesce(new.delivered_at, now());
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists order_consignments_stamp on order_consignments;
create trigger order_consignments_stamp
  before insert or update on order_consignments
  for each row execute function order_consignments_stamp();

create or replace function order_consignments_after_status()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  update order_items
     set fulfilment_status = new.status
   where order_id = new.order_id
     and seller_id = new.seller_id
     and fulfilment_status is distinct from new.status;
  perform rollup_order_fulfilment(new.order_id);
  return null;
end;
$$;

drop trigger if exists order_consignments_after_status on order_consignments;
create trigger order_consignments_after_status
  after update of status on order_consignments
  for each row
  when (old.status is distinct from new.status)
  execute function order_consignments_after_status();

-- A status set on the ORDER itself — an admin override, a payment or expiry
-- RPC, a cancellation — applies to every live parcel. Roll-ups are skipped:
-- they come from the parcels in the first place.
create or replace function orders_sync_consignments()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if coalesce(current_setting('tweekart.fulfilment_rollup', true), 'off') = 'on' then
    return null;
  end if;
  if new.status::text in ('cancelled', 'rejected') then
    update order_consignments
       set status = 'cancelled'
     where order_id = new.id
       and status <> 'cancelled';
  elsif new.status::text in ('placed', 'confirmed', 'packed', 'shipped', 'delivered') then
    update order_consignments
       set status = new.status::text
     where order_id = new.id
       and status <> 'cancelled'
       and status is distinct from new.status::text;
  end if;
  return null;
end;
$$;

drop trigger if exists orders_sync_consignments on orders;
create trigger orders_sync_consignments
  after update of status on orders
  for each row
  when (old.status is distinct from new.status)
  execute function orders_sync_consignments();

-- Safety net: any order line inserted outside the order RPCs still gets a
-- parcel (the RPCs create theirs, with fees, before inserting lines).
create or replace function order_items_ensure_consignment()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.seller_id is not null then
    insert into order_consignments (order_id, seller_id)
    values (new.order_id, new.seller_id)
    on conflict (order_id, seller_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists order_items_ensure_consignment on order_items;
create trigger order_items_ensure_consignment
  before insert on order_items
  for each row execute function order_items_ensure_consignment();

-- ---------------------------------------------------------------------------
-- Delivery pricing
-- ---------------------------------------------------------------------------

-- One entry per seller in p_items: what the customer pays for that parcel and
-- who pays the courier. p_delivery is the server's quote,
-- [{seller_id, fee, courier_quote, source: courier|flat|seller}], and is only
-- trusted because only the server can call the order functions (066).
create or replace function order_delivery_parcels(
  p_items jsonb,
  p_delivery jsonb,
  p_free_ship boolean,
  p_after_discount int
)
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  c_legacy_threshold constant int := 999;
  c_legacy_fee constant int := 49;
  c_max_fee constant int := 10000;
  v_parcels jsonb := '[]'::jsonb;
  v_seller uuid;
  v_first boolean := true;
  v_entry jsonb;
  v_source text;
  v_fee int;
  v_quote int;
  v_seller_pays boolean;
begin
  for v_seller in
    select distinct (it->>'seller_id')::uuid
      from jsonb_array_elements(p_items) it
     where it->>'seller_id' is not null
     order by 1
  loop
    if p_delivery is null then
      -- Pre-067 pricing: one flat fee for the order, carried on the first parcel.
      v_fee := case
        when v_first and not p_free_ship and p_after_discount > 0 and p_after_discount < c_legacy_threshold
          then c_legacy_fee
        else 0
      end;
      v_first := false;
      v_parcels := v_parcels || jsonb_build_object(
        'seller_id', v_seller, 'fee', v_fee, 'courier_quote', null,
        'source', 'legacy', 'seller_pays', false, 'seller_charge', 0
      );
      continue;
    end if;

    select e into v_entry
      from jsonb_array_elements(p_delivery) e
     where e->>'seller_id' = v_seller::text
     limit 1;
    if v_entry is null then
      raise exception 'delivery_quote_missing:%', v_seller;
    end if;

    v_source := coalesce(v_entry->>'source', '');
    v_fee := (v_entry->>'fee')::int;
    v_quote := (v_entry->>'courier_quote')::int;
    if v_source not in ('courier', 'flat', 'seller')
       or v_fee is null or v_fee < 0 or v_fee > c_max_fee
       or v_quote < 0 or v_quote > c_max_fee then
      raise exception 'delivery_quote_invalid:%', v_seller;
    end if;

    v_seller_pays := v_source = 'seller';
    if v_seller_pays then
      v_fee := 0;
    elsif p_free_ship then
      v_fee := 0;
      v_source := 'coupon';
    end if;

    v_parcels := v_parcels || jsonb_build_object(
      'seller_id', v_seller,
      'fee', v_fee,
      'courier_quote', v_quote,
      'source', v_source,
      'seller_pays', v_seller_pays,
      'seller_charge', case when v_seller_pays then coalesce(v_quote, 0) else 0 end
    );
  end loop;
  return v_parcels;
end;
$$;

-- ---------------------------------------------------------------------------
-- Order placement: cart
-- ---------------------------------------------------------------------------

drop function if exists place_order(uuid, uuid, jsonb, payment_method, text, integer);

create or replace function place_order(
  p_user_id uuid,
  p_address_id uuid,
  p_address_snapshot jsonb,
  p_payment_method payment_method,
  p_coupon_code text default null,
  p_expires_in_minutes integer default 15,
  p_delivery jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  c_gst_rate                constant numeric := 0.18;
  c_cod_max                 constant int := 30000;

  v_cart_id uuid;
  v_order_id uuid;
  v_order_no text;
  v_subtotal int := 0;
  v_discount int := 0;
  v_delivery_fee int := 0;
  v_tax int := 0;
  v_total int := 0;
  v_after_discount int;
  v_all_cod boolean := true;
  v_free_ship boolean := false;
  v_items_json jsonb := '[]'::jsonb;
  v_parcels jsonb;

  v_has_coupon boolean := false;
  v_coupon_id uuid;
  v_coupon_kind coupon_kind;
  v_coupon_value int;
  v_coupon_min int;
  v_coupon_max int;
  v_coupon_valid_from timestamptz;
  v_coupon_valid_to timestamptz;
  v_coupon_active boolean;
  v_coupon_usage_limit int;
  v_coupon_per_user_limit int;
  v_coupon_first_only boolean;
  v_redemption_count int;
  v_user_paid_orders int;

  v_item record;
  v_line_total int;
  v_commission_amount int;
  v_effective_price int;
  v_effective_stock int;
  v_effective_image text;
begin
  select id into v_cart_id from carts where user_id = p_user_id limit 1;
  if v_cart_id is null then raise exception 'cart_empty'; end if;

  perform 1
    from cart_items ci
    join products p on p.id = ci.product_id
   where ci.cart_id = v_cart_id
   order by p.id
     for update of p;

  -- Separate lock pass for variant rows — FOR UPDATE OF can't safely target
  -- the nullable side of the left join in the main select below.
  perform 1
    from cart_items ci
    join product_variants pv on pv.id = ci.variant_id
   where ci.cart_id = v_cart_id
     and ci.variant_id is not null
   order by pv.id
     for update of pv;

  for v_item in
    select ci.product_id, ci.variant_id, ci.qty,
           p.price, p.stock, p.approval_status, p.visible, p.cod_available,
           p.b2c_available, p.seller_id,
           p.name, p.images, p.condition,
           coalesce(c.commission_pct, 0) as commission_pct,
           (select b.name from brands b where b.id = p.brand_id) as brand_name,
           pv.price as variant_price, pv.stock as variant_stock,
           pv.images as variant_images, pv.attributes as variant_attributes,
           (ci.variant_id is not null and pv.id is null) as variant_missing
      from cart_items ci
      join products p on p.id = ci.product_id
      left join categories c on c.id = p.category_id
      left join product_variants pv on pv.id = ci.variant_id and pv.product_id = p.id
     where ci.cart_id = v_cart_id
     order by p.id
  loop
    if v_item.approval_status <> 'approved' or v_item.visible = false then
      raise exception 'unavailable:%', v_item.product_id;
    end if;
    if v_item.b2c_available = false then
      raise exception 'unavailable:%', v_item.product_id;
    end if;
    if v_item.variant_missing then
      raise exception 'unavailable:%', v_item.product_id;
    end if;

    v_effective_price := coalesce(v_item.variant_price, v_item.price);
    v_effective_stock := case when v_item.variant_id is not null then v_item.variant_stock else v_item.stock end;
    v_effective_image := case
      when v_item.variant_id is not null and coalesce(array_length(v_item.variant_images, 1), 0) > 0
        then v_item.variant_images[1]
      else coalesce((v_item.images)[1], null)
    end;

    if v_effective_stock < v_item.qty then
      raise exception 'insufficient_stock:%', v_item.product_id;
    end if;
    if v_item.cod_available = false then v_all_cod := false; end if;

    v_line_total := v_effective_price * v_item.qty;
    v_commission_amount := round(v_line_total * v_item.commission_pct / 100.0)::int;
    v_subtotal := v_subtotal + v_line_total;
    v_items_json := v_items_json || jsonb_build_object(
      'product_id', v_item.product_id,
      'variant_id', v_item.variant_id,
      'variant_attributes', v_item.variant_attributes,
      'qty',        v_item.qty,
      'unit_price', v_effective_price,
      'line_total', v_line_total,
      'name',       v_item.name,
      'brand',      v_item.brand_name,
      'condition',  v_item.condition::text,
      'image',      v_effective_image,
      'seller_id',  v_item.seller_id,
      'commission_pct', v_item.commission_pct,
      'commission_amount', v_commission_amount,
      'net_to_seller', v_line_total - v_commission_amount
    );
  end loop;

  if v_subtotal = 0 then raise exception 'cart_empty'; end if;

  if p_coupon_code is not null and length(trim(p_coupon_code)) > 0 then
    select id, kind, value, min_subtotal, max_discount, valid_from, valid_to,
           active, usage_limit, per_user_limit, first_order_only
      into v_coupon_id, v_coupon_kind, v_coupon_value, v_coupon_min, v_coupon_max,
           v_coupon_valid_from, v_coupon_valid_to, v_coupon_active,
           v_coupon_usage_limit, v_coupon_per_user_limit, v_coupon_first_only
      from coupons
     where code = upper(trim(p_coupon_code));

    if not found then raise exception 'coupon_not_found'; end if;
    v_has_coupon := true;

    if v_coupon_active = false then raise exception 'coupon_inactive'; end if;
    if v_coupon_valid_from is not null and now() < v_coupon_valid_from then raise exception 'coupon_not_started'; end if;
    if v_coupon_valid_to is not null and now() > v_coupon_valid_to then raise exception 'coupon_expired'; end if;
    if v_subtotal < v_coupon_min then raise exception 'coupon_below_min'; end if;

    if v_coupon_usage_limit is not null then
      select count(*) into v_redemption_count from coupon_redemptions where coupon_id = v_coupon_id;
      if v_redemption_count >= v_coupon_usage_limit then raise exception 'coupon_usage_exhausted'; end if;
    end if;

    select count(*) into v_redemption_count
      from coupon_redemptions where coupon_id = v_coupon_id and user_id = p_user_id;
    if v_redemption_count >= v_coupon_per_user_limit then raise exception 'coupon_user_limit'; end if;

    if v_coupon_first_only then
      select count(*) into v_user_paid_orders
        from orders where user_id = p_user_id and payment_status = 'paid';
      if v_user_paid_orders > 0 then raise exception 'coupon_first_order_only'; end if;
    end if;

    if v_coupon_kind = 'percent' then
      v_discount := floor(v_subtotal * v_coupon_value / 100.0);
      if v_coupon_max is not null and v_discount > v_coupon_max then v_discount := v_coupon_max; end if;
    elsif v_coupon_kind = 'flat' then
      v_discount := least(v_coupon_value, v_subtotal);
    elsif v_coupon_kind = 'free_shipping' then
      v_free_ship := true;
    end if;
  end if;

  v_after_discount := greatest(0, v_subtotal - v_discount);
  -- Delivery: one charge per seller's parcel (067).
  v_parcels := order_delivery_parcels(v_items_json, p_delivery, v_free_ship, v_after_discount);
  select coalesce(sum((p->>'fee')::int), 0) into v_delivery_fee from jsonb_array_elements(v_parcels) p;
  -- Tax is GST-inclusive (see migration 006).
  v_tax := round((v_after_discount * c_gst_rate) / (1 + c_gst_rate));
  v_total := v_after_discount + v_delivery_fee;

  if p_payment_method = 'cod' then
    if not v_all_cod then raise exception 'cod_ineligible:items'; end if;
    if v_total > c_cod_max then raise exception 'cod_ineligible:cap'; end if;
  end if;

  v_order_no := 'TK-'
    || lpad((1000 + floor(random()*9000))::int::text, 4, '0')
    || '-'
    || lpad((1000 + floor(random()*9000))::int::text, 4, '0');

  insert into orders (
    order_no, user_id, address_id, address_snapshot,
    payment_method, payment_status, status,
    subtotal, discount, delivery_fee, tax, total,
    expires_at
  ) values (
    v_order_no, p_user_id, p_address_id, p_address_snapshot,
    p_payment_method, 'pending', 'pending_payment',
    v_subtotal, v_discount, v_delivery_fee, v_tax, v_total,
    now() + make_interval(mins => p_expires_in_minutes)
  ) returning id into v_order_id;

  -- Parcels before lines, so each line's consignment already carries its fee.
  insert into order_consignments (
    order_id, seller_id, delivery_fee, courier_quote, fee_source,
    seller_pays_shipping, seller_shipping_charge
  )
  select v_order_id,
         (p->>'seller_id')::uuid,
         (p->>'fee')::int,
         (p->>'courier_quote')::int,
         p->>'source',
         (p->>'seller_pays')::boolean,
         (p->>'seller_charge')::int
    from jsonb_array_elements(v_parcels) p;

  insert into order_items (
    order_id, product_id, variant_id, name, brand, condition, image, unit_price, qty, line_total,
    seller_id, commission_pct, commission_amount, net_to_seller, variant_attributes
  )
  select v_order_id,
         (it->>'product_id')::uuid,
         (it->>'variant_id')::uuid,
         it->>'name',
         it->>'brand',
         (it->>'condition')::product_condition,
         it->>'image',
         (it->>'unit_price')::int,
         (it->>'qty')::int,
         (it->>'line_total')::int,
         (it->>'seller_id')::uuid,
         (it->>'commission_pct')::numeric,
         (it->>'commission_amount')::int,
         (it->>'net_to_seller')::int,
         case when (it->>'variant_id') is not null then (it->'variant_attributes') else null end
    from jsonb_array_elements(v_items_json) it;

  -- Non-variant lines: decrement products.stock directly (unchanged behavior).
  update products p
     set stock = p.stock - (it->>'qty')::int
    from jsonb_array_elements(v_items_json) it
   where p.id = (it->>'product_id')::uuid
     and (it->>'variant_id') is null;

  -- Variant lines: decrement the specific variant's stock. The migration-046
  -- rollup trigger keeps the parent product's stock (sum of variants) in sync.
  update product_variants pv
     set stock = pv.stock - (it->>'qty')::int
    from jsonb_array_elements(v_items_json) it
   where pv.id = (it->>'variant_id')::uuid
     and (it->>'variant_id') is not null;

  if v_has_coupon then
    insert into coupon_redemptions (coupon_id, user_id, order_id, discount)
    values (v_coupon_id, p_user_id, v_order_id, v_discount);
  end if;

  delete from cart_items where cart_id = v_cart_id;
  update carts set applied_coupon_code = null where id = v_cart_id;

  return jsonb_build_object(
    'order_id',     v_order_id,
    'order_no',     v_order_no,
    'subtotal',     v_subtotal,
    'discount',     v_discount,
    'delivery_fee', v_delivery_fee,
    'tax',          v_tax,
    'total',        v_total
  );
end;
$function$;

-- ---------------------------------------------------------------------------
-- Order placement: buy now
-- ---------------------------------------------------------------------------

drop function if exists place_buy_now_order(uuid, uuid, integer, uuid, jsonb, payment_method, text, integer, uuid);

create or replace function place_buy_now_order(
  p_user_id uuid,
  p_product_id uuid,
  p_qty integer,
  p_address_id uuid,
  p_address_snapshot jsonb,
  p_payment_method payment_method,
  p_coupon_code text default null,
  p_expires_in_minutes integer default 15,
  p_variant_id uuid default null,
  p_delivery jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  c_gst_rate                constant numeric := 0.18;
  c_cod_max                 constant int := 30000;

  v_order_id uuid;
  v_order_no text;
  v_qty int;
  v_subtotal int := 0;
  v_discount int := 0;
  v_delivery_fee int := 0;
  v_tax int := 0;
  v_total int := 0;
  v_after_discount int;
  v_all_cod boolean := true;
  v_free_ship boolean := false;
  v_items_json jsonb := '[]'::jsonb;
  v_parcels jsonb;

  v_price int;
  v_stock int;
  v_approval approval_status;
  v_visible boolean;
  v_b2c boolean;
  v_cod boolean;
  v_name text;
  v_images text[];
  v_condition product_condition;
  v_brand_name text;
  v_seller_id uuid;
  v_commission_pct numeric;
  v_commission_amount int;
  v_line_total int;

  v_variant_price int;
  v_variant_stock int;
  v_variant_images text[];
  v_variant_attributes jsonb;
  v_effective_price int;
  v_effective_stock int;
  v_effective_image text;

  v_has_coupon boolean := false;
  v_coupon_id uuid;
  v_coupon_kind coupon_kind;
  v_coupon_value int;
  v_coupon_min int;
  v_coupon_max int;
  v_coupon_valid_from timestamptz;
  v_coupon_valid_to timestamptz;
  v_coupon_active boolean;
  v_coupon_usage_limit int;
  v_coupon_per_user_limit int;
  v_coupon_first_only boolean;
  v_redemption_count int;
  v_user_paid_orders int;
begin
  -- 1) Lock the single product row. seller_id + the category commission rate
  -- come along here so the order line can be attributed (migration 057).
  select p.price, p.stock, p.approval_status, p.visible, p.b2c_available,
         p.cod_available, p.name, p.images, p.condition, p.seller_id,
         (select b.name from brands b where b.id = p.brand_id),
         coalesce((select c.commission_pct from categories c where c.id = p.category_id), 0)
    into v_price, v_stock, v_approval, v_visible, v_b2c,
         v_cod, v_name, v_images, v_condition, v_seller_id,
         v_brand_name, v_commission_pct
    from products p
   where p.id = p_product_id
     for update of p;

  if not found then raise exception 'unavailable:%', p_product_id; end if;

  -- 1b) Lock + read the variant row, if one was picked.
  if p_variant_id is not null then
    select pv.price, pv.stock, pv.images, pv.attributes
      into v_variant_price, v_variant_stock, v_variant_images, v_variant_attributes
      from product_variants pv
     where pv.id = p_variant_id
       and pv.product_id = p_product_id
       for update;
    if not found then raise exception 'unavailable:%', p_product_id; end if;
  end if;

  -- 2) Re-validate inside the lock (B2C surface only).
  if v_approval <> 'approved' or v_visible = false or v_b2c = false then
    raise exception 'unavailable:%', p_product_id;
  end if;

  v_effective_price := coalesce(v_variant_price, v_price);
  v_effective_stock := case when p_variant_id is not null then v_variant_stock else v_stock end;
  v_effective_image := case
    when p_variant_id is not null and coalesce(array_length(v_variant_images, 1), 0) > 0
      then v_variant_images[1]
    else coalesce(v_images[1], null)
  end;

  -- 3) Clamp qty to [1, stock] — the trust boundary, client value not trusted.
  v_qty := greatest(1, coalesce(p_qty, 1));
  if v_effective_stock < v_qty then raise exception 'insufficient_stock:%', p_product_id; end if;
  if v_cod = false then v_all_cod := false; end if;

  v_line_total := v_effective_price * v_qty;
  v_commission_amount := round(v_line_total * v_commission_pct / 100.0)::int;
  v_subtotal := v_line_total;
  v_items_json := jsonb_build_array(jsonb_build_object(
    'product_id', p_product_id,
    'variant_id', p_variant_id,
    'variant_attributes', v_variant_attributes,
    'qty',        v_qty,
    'unit_price', v_effective_price,
    'line_total', v_line_total,
    'name',       v_name,
    'brand',      v_brand_name,
    'condition',  v_condition::text,
    'image',      v_effective_image,
    'seller_id',  v_seller_id,
    'commission_pct', v_commission_pct,
    'commission_amount', v_commission_amount,
    'net_to_seller', v_line_total - v_commission_amount
  ));

  -- 4) Coupon validation (mirrors place_order / features/coupons/server.ts).
  if p_coupon_code is not null and length(trim(p_coupon_code)) > 0 then
    select id, kind, value, min_subtotal, max_discount, valid_from, valid_to,
           active, usage_limit, per_user_limit, first_order_only
      into v_coupon_id, v_coupon_kind, v_coupon_value, v_coupon_min, v_coupon_max,
           v_coupon_valid_from, v_coupon_valid_to, v_coupon_active,
           v_coupon_usage_limit, v_coupon_per_user_limit, v_coupon_first_only
      from coupons
     where code = upper(trim(p_coupon_code));

    if not found then raise exception 'coupon_not_found'; end if;
    v_has_coupon := true;

    if v_coupon_active = false then raise exception 'coupon_inactive'; end if;
    if v_coupon_valid_from is not null and now() < v_coupon_valid_from then raise exception 'coupon_not_started'; end if;
    if v_coupon_valid_to is not null and now() > v_coupon_valid_to then raise exception 'coupon_expired'; end if;
    if v_subtotal < v_coupon_min then raise exception 'coupon_below_min'; end if;

    if v_coupon_usage_limit is not null then
      select count(*) into v_redemption_count from coupon_redemptions where coupon_id = v_coupon_id;
      if v_redemption_count >= v_coupon_usage_limit then raise exception 'coupon_usage_exhausted'; end if;
    end if;

    select count(*) into v_redemption_count
      from coupon_redemptions where coupon_id = v_coupon_id and user_id = p_user_id;
    if v_redemption_count >= v_coupon_per_user_limit then raise exception 'coupon_user_limit'; end if;

    if v_coupon_first_only then
      select count(*) into v_user_paid_orders
        from orders where user_id = p_user_id and payment_status = 'paid';
      if v_user_paid_orders > 0 then raise exception 'coupon_first_order_only'; end if;
    end if;

    if v_coupon_kind = 'percent' then
      v_discount := floor(v_subtotal * v_coupon_value / 100.0);
      if v_coupon_max is not null and v_discount > v_coupon_max then v_discount := v_coupon_max; end if;
    elsif v_coupon_kind = 'flat' then
      v_discount := least(v_coupon_value, v_subtotal);
    elsif v_coupon_kind = 'free_shipping' then
      v_free_ship := true;
    end if;
  end if;

  -- 5) Totals — TAX-INCLUSIVE (mirrors place_order after 006_tax_inclusive.sql),
  -- delivery per seller's parcel (067).
  v_after_discount := greatest(0, v_subtotal - v_discount);
  v_parcels := order_delivery_parcels(v_items_json, p_delivery, v_free_ship, v_after_discount);
  select coalesce(sum((p->>'fee')::int), 0) into v_delivery_fee from jsonb_array_elements(v_parcels) p;
  v_tax := round((v_after_discount * c_gst_rate) / (1 + c_gst_rate));
  v_total := v_after_discount + v_delivery_fee;

  -- 6) COD eligibility (re-checked here so client can't bypass)
  if p_payment_method = 'cod' then
    if not v_all_cod then raise exception 'cod_ineligible:items'; end if;
    if v_total > c_cod_max then raise exception 'cod_ineligible:cap'; end if;
  end if;

  -- 7) Order number
  v_order_no := 'TK-'
    || lpad((1000 + floor(random()*9000))::int::text, 4, '0')
    || '-'
    || lpad((1000 + floor(random()*9000))::int::text, 4, '0');

  -- 8) Insert order
  insert into orders (
    order_no, user_id, address_id, address_snapshot,
    payment_method, payment_status, status,
    subtotal, discount, delivery_fee, tax, total,
    expires_at
  ) values (
    v_order_no, p_user_id, p_address_id, p_address_snapshot,
    p_payment_method, 'pending', 'pending_payment',
    v_subtotal, v_discount, v_delivery_fee, v_tax, v_total,
    now() + make_interval(mins => p_expires_in_minutes)
  ) returning id into v_order_id;

  -- 8b) The parcel, before its line.
  insert into order_consignments (
    order_id, seller_id, delivery_fee, courier_quote, fee_source,
    seller_pays_shipping, seller_shipping_charge
  )
  select v_order_id,
         (p->>'seller_id')::uuid,
         (p->>'fee')::int,
         (p->>'courier_quote')::int,
         p->>'source',
         (p->>'seller_pays')::boolean,
         (p->>'seller_charge')::int
    from jsonb_array_elements(v_parcels) p;

  -- 9) Item — now carrying seller_id + commission, so the line shows up in the
  -- seller panel / seller earnings / admin "Seller" column like a cart order.
  insert into order_items (
    order_id, product_id, variant_id, name, brand, condition, image,
    unit_price, qty, line_total, variant_attributes,
    seller_id, commission_pct, commission_amount, net_to_seller
  )
  select v_order_id,
         (it->>'product_id')::uuid,
         (it->>'variant_id')::uuid,
         it->>'name',
         it->>'brand',
         (it->>'condition')::product_condition,
         it->>'image',
         (it->>'unit_price')::int,
         (it->>'qty')::int,
         (it->>'line_total')::int,
         case when (it->>'variant_id') is not null then (it->'variant_attributes') else null end,
         (it->>'seller_id')::uuid,
         (it->>'commission_pct')::numeric,
         (it->>'commission_amount')::int,
         (it->>'net_to_seller')::int
    from jsonb_array_elements(v_items_json) it;

  -- 10) Stock decrement (atomic with the locks from steps 1/1b)
  if p_variant_id is not null then
    update product_variants set stock = stock - v_qty where id = p_variant_id;
  else
    update products set stock = stock - v_qty where id = p_product_id;
  end if;

  -- 11) Coupon redemption
  if v_has_coupon then
    insert into coupon_redemptions (coupon_id, user_id, order_id, discount)
    values (v_coupon_id, p_user_id, v_order_id, v_discount);
  end if;

  -- NOTE: cart_items / carts are intentionally NOT touched.

  return jsonb_build_object(
    'order_id',     v_order_id,
    'order_no',     v_order_no,
    'subtotal',     v_subtotal,
    'discount',     v_discount,
    'delivery_fee', v_delivery_fee,
    'tax',          v_tax,
    'total',        v_total
  );
end;
$function$;

-- ---------------------------------------------------------------------------
-- Payouts
-- ---------------------------------------------------------------------------

-- What a seller can be paid for a period: their net on parcels that are
-- delivered, on orders that are wholly delivered and past the return window,
-- minus the courier charges on parcels the seller ships at their own cost.
-- (Returns are raised against the whole order, hence the order-level window.)
create or replace function seller_payable_amount(p_seller_id uuid, p_period_start date, p_period_end date)
returns integer
language sql
stable
set search_path = public, pg_temp
as $function$
  with eligible as (
    select c.order_id, c.seller_shipping_charge
      from order_consignments c
      join orders o on o.id = c.order_id
     where c.seller_id = p_seller_id
       and c.status = 'delivered'
       and o.status = 'delivered'
       and o.delivered_at is not null
       and o.delivered_at + interval '7 days' < now()
       and o.placed_at::date >= p_period_start
       and o.placed_at::date <= p_period_end
       -- Exclude anything with a return that isn't conclusively rejected.
       and not exists (
         select 1 from returns r
          where r.order_id = o.id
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
  )::int;
$function$;

-- ---------------------------------------------------------------------------
-- Tracking, on the booking record (065)
-- ---------------------------------------------------------------------------

alter table order_shipments add column if not exists quoted_rate int;
alter table order_shipments add column if not exists tracking_status text;
alter table order_shipments add column if not exists tracking_updated_at timestamptz;
alter table order_shipments add column if not exists etd text;
create index if not exists idx_order_shipments_awb on order_shipments (awb_code) where awb_code is not null;
