-- Direct "Buy Now" — single-product order placement.
-- Adds: place_buy_now_order, a sibling of place_order (001_checkout_hardening.sql)
-- that takes one product + qty directly instead of reading the cart. It NEVER
-- touches cart_items / carts, so a customer's existing cart is left untouched.
--
-- Validation, coupon, totals, COD, expires_at and return shape mirror place_order
-- exactly. Stock restock for abandoned buy-now orders is handled by the existing
-- cancel_expired_orders cron (they carry the same expires_at + pending status).
--
-- Run order: apply once, after 001. Idempotent (CREATE OR REPLACE).

create or replace function place_buy_now_order(
  p_user_id uuid,
  p_product_id uuid,
  p_qty int,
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
  -- These must match lib/pricing.ts (same duplication caveat as place_order).
  c_free_delivery_threshold constant int := 999;
  c_delivery_fee            constant int := 49;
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

  -- Locked product snapshot.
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
  -- 1) Lock the single product row.
  select p.price, p.stock, p.approval_status, p.visible, p.b2c_available,
         p.cod_available, p.name, p.images, p.condition,
         (select b.name from brands b where b.id = p.brand_id)
    into v_price, v_stock, v_approval, v_visible, v_b2c,
         v_cod, v_name, v_images, v_condition, v_brand_name
    from products p
   where p.id = p_product_id
     for update of p;

  if not found then raise exception 'unavailable:%', p_product_id; end if;

  -- 2) Re-validate inside the lock (B2C surface only).
  if v_approval <> 'approved' or v_visible = false or v_b2c = false then
    raise exception 'unavailable:%', p_product_id;
  end if;

  -- 3) Clamp qty to [1, stock] — the trust boundary, client value not trusted.
  v_qty := greatest(1, coalesce(p_qty, 1));
  if v_stock < v_qty then raise exception 'insufficient_stock:%', p_product_id; end if;
  if v_cod = false then v_all_cod := false; end if;

  v_subtotal := v_price * v_qty;
  v_items_json := jsonb_build_array(jsonb_build_object(
    'product_id', p_product_id,
    'qty',        v_qty,
    'unit_price', v_price,
    'line_total', v_price * v_qty,
    'name',       v_name,
    'brand',      v_brand_name,
    'condition',  v_condition::text,
    'image',      coalesce(v_images[1], null)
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

  -- 5) Totals — TAX-INCLUSIVE (mirrors place_order after 006_tax_inclusive.sql).
  --   subtotal is already GST-inclusive; tax is the *extracted* GST share,
  --   recorded for the invoice only. total = afterDiscount + delivery_fee
  --   (NO additive tax — must match lib/pricing.ts computeTax/computeDelivery).
  v_after_discount := greatest(0, v_subtotal - v_discount);
  if v_free_ship or v_after_discount <= 0 or v_after_discount >= c_free_delivery_threshold then
    v_delivery_fee := 0;
  else
    v_delivery_fee := c_delivery_fee;
  end if;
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

  -- 9) Item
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

  -- 10) Stock decrement (atomic with the lock from step 1)
  update products set stock = stock - v_qty where id = p_product_id;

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
$$;
