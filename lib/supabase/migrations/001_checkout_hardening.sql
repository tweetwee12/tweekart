-- Checkout + payment hardening.
-- Adds: expires_at on orders, unique partial index on razorpay_payment_id,
-- and four RPCs: place_order, mark_order_paid, mark_cod_placed, cancel_expired_orders.
--
-- Run order: apply once. Idempotent (uses CREATE OR REPLACE / IF NOT EXISTS).

-- ---------------------------------------------------------------------------
-- Schema additions
-- ---------------------------------------------------------------------------

alter table orders add column if not exists expires_at timestamptz;

create unique index if not exists uq_orders_razorpay_payment_id
  on orders (razorpay_payment_id)
  where razorpay_payment_id is not null;

-- ---------------------------------------------------------------------------
-- place_order: atomic order creation.
--   * SELECT … FOR UPDATE on the products in the cart (no oversell).
--   * Re-validates approval/visibility/stock/COD inside the lock.
--   * Recomputes totals server-side (the trust boundary; client values ignored).
--   * Applies the cart's stored coupon code, if any, and records the redemption.
--   * Decrements stock, inserts order + order_items, clears the cart.
--   * Returns { order_id, order_no, subtotal, discount, delivery_fee, tax, total }.
--
-- Raises 'cart_empty', 'unavailable:<product_id>', 'insufficient_stock:<product_id>',
-- 'cod_ineligible:items', 'cod_ineligible:cap', 'coupon_*' on rule violations.
-- ---------------------------------------------------------------------------

create or replace function place_order(
  p_user_id uuid,
  p_address_id uuid,
  p_address_snapshot jsonb,
  p_payment_method payment_method,
  p_coupon_code text default null,
  p_expires_in_minutes int default 15
) returns jsonb
language plpgsql
security definer
as $$
declare
  -- These must match lib/pricing.ts. Postgres has no easy way to share them,
  -- so we duplicate here and rely on review discipline.
  c_free_delivery_threshold constant int := 999;
  c_delivery_fee            constant int := 49;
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
begin
  -- 1) Resolve cart
  select id into v_cart_id from carts where user_id = p_user_id limit 1;
  if v_cart_id is null then raise exception 'cart_empty'; end if;

  -- 2) Lock product rows for every cart line. Sorting by id makes the lock
  --    order deterministic across concurrent orders → no deadlocks.
  perform 1
    from cart_items ci
    join products p on p.id = ci.product_id
   where ci.cart_id = v_cart_id
   order by p.id
     for update of p;

  -- 3) Validate + collect line snapshots
  for v_item in
    select ci.product_id, ci.qty,
           p.price, p.stock, p.approval_status, p.visible, p.cod_available,
           p.name, p.images, p.condition,
           (select b.name from brands b where b.id = p.brand_id) as brand_name
      from cart_items ci
      join products p on p.id = ci.product_id
     where ci.cart_id = v_cart_id
     order by p.id
  loop
    if v_item.approval_status <> 'approved' or v_item.visible = false then
      raise exception 'unavailable:%', v_item.product_id;
    end if;
    if v_item.stock < v_item.qty then
      raise exception 'insufficient_stock:%', v_item.product_id;
    end if;
    if v_item.cod_available = false then v_all_cod := false; end if;

    v_subtotal := v_subtotal + (v_item.price * v_item.qty);
    v_items_json := v_items_json || jsonb_build_object(
      'product_id', v_item.product_id,
      'qty',        v_item.qty,
      'unit_price', v_item.price,
      'line_total', v_item.price * v_item.qty,
      'name',       v_item.name,
      'brand',      v_item.brand_name,
      'condition',  v_item.condition::text,
      'image',      coalesce((v_item.images)[1], null)
    );
  end loop;

  if v_subtotal = 0 then raise exception 'cart_empty'; end if;

  -- 4) Coupon validation (mirrors features/coupons/server.ts).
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

  -- 5) Totals
  v_after_discount := greatest(0, v_subtotal - v_discount);
  if v_free_ship or v_after_discount <= 0 or v_after_discount >= c_free_delivery_threshold then
    v_delivery_fee := 0;
  else
    v_delivery_fee := c_delivery_fee;
  end if;
  v_tax := round(v_after_discount * c_gst_rate);
  v_total := v_after_discount + v_delivery_fee + v_tax;

  -- 6) COD eligibility (re-checked here so client can't bypass)
  if p_payment_method = 'cod' then
    if not v_all_cod then raise exception 'cod_ineligible:items'; end if;
    if v_total > c_cod_max then raise exception 'cod_ineligible:cap'; end if;
  end if;

  -- 7) Order number (collisions: order_no is unique, retry happens at app layer)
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

  -- 9) Items
  insert into order_items (order_id, product_id, name, brand, condition, image, unit_price, qty, line_total)
  select v_order_id,
         (it->>'product_id')::uuid,
         it->>'name',
         it->>'brand',
         (it->>'condition')::product_condition,
         it->>'image',
         (it->>'unit_price')::int,
         (it->>'qty')::int,
         (it->>'line_total')::int
    from jsonb_array_elements(v_items_json) it;

  -- 10) Stock decrement (atomic with the lock acquired in step 2)
  update products p
     set stock = p.stock - (it->>'qty')::int
    from jsonb_array_elements(v_items_json) it
   where p.id = (it->>'product_id')::uuid;

  -- 11) Coupon redemption
  if v_has_coupon then
    insert into coupon_redemptions (coupon_id, user_id, order_id, discount)
    values (v_coupon_id, p_user_id, v_order_id, v_discount);
  end if;

  -- 12) Clear the cart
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
$$;

-- ---------------------------------------------------------------------------
-- mark_order_paid: idempotent paid transition.
--   Only flips pending→paid; returns true on the first call, false thereafter.
-- ---------------------------------------------------------------------------

create or replace function mark_order_paid(
  p_order_id uuid,
  p_razorpay_payment_id text,
  p_razorpay_order_id text
) returns boolean
language plpgsql
security definer
as $$
declare
  v_updated int;
begin
  update orders
     set payment_status = 'paid',
         status = 'placed',
         razorpay_payment_id = p_razorpay_payment_id,
         razorpay_order_id   = p_razorpay_order_id,
         placed_at = now()
   where id = p_order_id
     and payment_status = 'pending'
     and status = 'pending_payment';
  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

-- ---------------------------------------------------------------------------
-- mark_cod_placed: idempotent COD placement.
-- ---------------------------------------------------------------------------

create or replace function mark_cod_placed(
  p_order_id uuid,
  p_user_id uuid
) returns boolean
language plpgsql
security definer
as $$
declare
  v_updated int;
begin
  update orders
     set status = 'placed',
         placed_at = now()
   where id = p_order_id
     and user_id = p_user_id
     and payment_method = 'cod'
     and status = 'pending_payment';
  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

-- ---------------------------------------------------------------------------
-- cancel_expired_orders: restores stock for pending orders past expires_at
-- and marks them cancelled. Returns the count of orders cancelled.
-- Intended to be called by a cron job every few minutes.
-- ---------------------------------------------------------------------------

create or replace function cancel_expired_orders() returns int
language plpgsql
security definer
as $$
declare
  v_count int := 0;
  v_order record;
begin
  for v_order in
    select id from orders
     where status = 'pending_payment'
       and payment_status = 'pending'
       and expires_at is not null
       and expires_at < now()
     for update skip locked
  loop
    update products p
       set stock = p.stock + oi.qty
      from order_items oi
     where oi.order_id = v_order.id and p.id = oi.product_id;

    update orders set status = 'cancelled' where id = v_order.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
