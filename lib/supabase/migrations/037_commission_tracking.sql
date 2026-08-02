-- 037_commission_tracking.sql
-- Commission tracking was dead on arrival for BOTH channels: order_items has
-- had seller_id/commission_pct/commission_amount/net_to_seller columns since
-- early on (see schema.sql, migration 002's seller_payable_amount already
-- reads net_to_seller), but the live place_order RPC (migration 009) never
-- populated them — every historical order_items row sits at seller_id=null,
-- commission_amount=0, net_to_seller=0. b2b_order_items never had these
-- columns at all; B2B settles by verified bank transfer with no commission
-- concept in the schema. This migration:
--   1. Adds the same four columns to b2b_order_items.
--   2. Redefines place_order and place_b2b_order to actually compute and
--      store commission at checkout time, using the seller's sellers.
--      commission_pct for BOTH channels (one rate per seller, admin note:
--      B2C and B2B commission are not currently differentiated).
--   3. Backfills every existing historical row in both tables using each
--      product's CURRENT seller + commission_pct — the best available
--      approximation, since the original per-order rate was never captured.
--
-- Idempotent: re-running converges (backfill only touches rows still at the
-- zeroed defaults; create-or-replace is safe to repeat).

begin;

alter table b2b_order_items
  add column if not exists seller_id uuid,
  add column if not exists commission_pct numeric(5,2),
  add column if not exists commission_amount integer not null default 0,
  add column if not exists net_to_seller integer not null default 0;

-- ---------------------------------------------------------------------------
-- Backfill: order_items (B2C).
-- ---------------------------------------------------------------------------
update order_items oi
   set seller_id = p.seller_id,
       commission_pct = s.commission_pct,
       commission_amount = round(oi.line_total * s.commission_pct / 100.0)::int,
       net_to_seller = oi.line_total - round(oi.line_total * s.commission_pct / 100.0)::int
  from products p
  join sellers s on s.user_id = p.seller_id
 where oi.product_id = p.id
   and oi.seller_id is null;

-- ---------------------------------------------------------------------------
-- Backfill: b2b_order_items.
-- ---------------------------------------------------------------------------
update b2b_order_items boi
   set seller_id = p.seller_id,
       commission_pct = s.commission_pct,
       commission_amount = round(boi.line_total * s.commission_pct / 100.0)::int,
       net_to_seller = boi.line_total - round(boi.line_total * s.commission_pct / 100.0)::int
  from products p
  join sellers s on s.user_id = p.seller_id
 where boi.product_id = p.id
   and boi.seller_id is null;

-- ---------------------------------------------------------------------------
-- place_order (B2C) — same body as migration 009, plus per-item commission.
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
  v_line_total int;
  v_commission_amount int;
begin
  select id into v_cart_id from carts where user_id = p_user_id limit 1;
  if v_cart_id is null then raise exception 'cart_empty'; end if;

  perform 1
    from cart_items ci
    join products p on p.id = ci.product_id
   where ci.cart_id = v_cart_id
   order by p.id
     for update of p;

  for v_item in
    select ci.product_id, ci.qty,
           p.price, p.stock, p.approval_status, p.visible, p.cod_available,
           p.b2c_available, p.seller_id,
           p.name, p.images, p.condition,
           coalesce(s.commission_pct, 0) as commission_pct,
           (select b.name from brands b where b.id = p.brand_id) as brand_name
      from cart_items ci
      join products p on p.id = ci.product_id
      left join sellers s on s.user_id = p.seller_id
     where ci.cart_id = v_cart_id
     order by p.id
  loop
    if v_item.approval_status <> 'approved' or v_item.visible = false then
      raise exception 'unavailable:%', v_item.product_id;
    end if;
    if v_item.b2c_available = false then
      raise exception 'unavailable:%', v_item.product_id;
    end if;
    if v_item.stock < v_item.qty then
      raise exception 'insufficient_stock:%', v_item.product_id;
    end if;
    if v_item.cod_available = false then v_all_cod := false; end if;

    v_line_total := v_item.price * v_item.qty;
    v_commission_amount := round(v_line_total * v_item.commission_pct / 100.0)::int;
    v_subtotal := v_subtotal + v_line_total;
    v_items_json := v_items_json || jsonb_build_object(
      'product_id', v_item.product_id,
      'qty',        v_item.qty,
      'unit_price', v_item.price,
      'line_total', v_line_total,
      'name',       v_item.name,
      'brand',      v_item.brand_name,
      'condition',  v_item.condition::text,
      'image',      coalesce((v_item.images)[1], null),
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
  if v_free_ship or v_after_discount <= 0 or v_after_discount >= c_free_delivery_threshold then
    v_delivery_fee := 0;
  else
    v_delivery_fee := c_delivery_fee;
  end if;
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

  insert into order_items (
    order_id, product_id, name, brand, condition, image, unit_price, qty, line_total,
    seller_id, commission_pct, commission_amount, net_to_seller
  )
  select v_order_id,
         (it->>'product_id')::uuid,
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
         (it->>'net_to_seller')::int
    from jsonb_array_elements(v_items_json) it;

  update products p
     set stock = p.stock - (it->>'qty')::int
    from jsonb_array_elements(v_items_json) it
   where p.id = (it->>'product_id')::uuid;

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
$$;

-- ---------------------------------------------------------------------------
-- place_b2b_order — same body as migration 028, plus per-item commission.
-- ---------------------------------------------------------------------------
create or replace function place_b2b_order(
  p_user_id uuid,
  p_address_id uuid,
  p_address_snapshot jsonb
) returns jsonb
language plpgsql
security definer
as $$
declare
  c_free_delivery_threshold constant int := 25000;
  c_delivery_fee            constant int := 0;
  c_gst_rate                constant numeric := 0.18;

  v_cart_id uuid;
  v_order_id uuid;
  v_order_no text;
  v_subtotal int := 0;
  v_delivery_fee int := 0;
  v_tax int := 0;
  v_total int := 0;
  v_items_json jsonb := '[]'::jsonb;

  v_item record;
  v_tier record;
  v_line_total int;
  v_commission_amount int;
begin
  select id into v_cart_id from b2b_carts where user_id = p_user_id;
  if v_cart_id is null then raise exception 'cart_empty'; end if;

  perform 1
    from b2b_cart_items ci
    join products p on p.id = ci.product_id
   where ci.cart_id = v_cart_id
   order by p.id
     for update of p;

  for v_item in
    select ci.product_id, ci.qty,
           p.stock, p.approval_status, p.visible, p.b2b_available, p.b2b_moq,
           p.name, p.images, p.condition, p.seller_id,
           coalesce(s.commission_pct, 0) as commission_pct,
           (select b.name from brands b where b.id = p.brand_id) as brand_name
      from b2b_cart_items ci
      join products p on p.id = ci.product_id
      left join sellers s on s.user_id = p.seller_id
     where ci.cart_id = v_cart_id
     order by p.id
  loop
    if v_item.approval_status <> 'approved' or v_item.visible = false then
      raise exception 'unavailable:%', v_item.product_id;
    end if;
    if v_item.b2b_available = false then
      raise exception 'not_b2b:%', v_item.product_id;
    end if;
    if v_item.stock < v_item.qty then
      raise exception 'insufficient_stock:%', v_item.product_id;
    end if;
    if coalesce(v_item.b2b_moq, 1) > v_item.qty then
      raise exception 'below_moq:%', v_item.product_id;
    end if;

    select id, label, unit_price
      into v_tier
      from b2b_price_tiers
     where product_id = v_item.product_id
       and active = true
       and v_item.qty >= min_qty
       and (max_qty is null or v_item.qty <= max_qty)
     order by min_qty desc
     limit 1;
    if not found then
      raise exception 'no_matching_tier:%', v_item.product_id;
    end if;

    v_line_total := v_tier.unit_price * v_item.qty;
    v_commission_amount := round(v_line_total * v_item.commission_pct / 100.0)::int;
    v_subtotal := v_subtotal + v_line_total;
    v_items_json := v_items_json || jsonb_build_object(
      'product_id', v_item.product_id,
      'qty',        v_item.qty,
      'unit_price', v_tier.unit_price,
      'line_total', v_line_total,
      'name',       v_item.name,
      'brand',      v_item.brand_name,
      'condition',  v_item.condition::text,
      'image',      coalesce((v_item.images)[1], null),
      'tier_label', v_tier.label,
      'seller_id',  v_item.seller_id,
      'commission_pct', v_item.commission_pct,
      'commission_amount', v_commission_amount,
      'net_to_seller', v_line_total - v_commission_amount
    );
  end loop;

  if v_subtotal = 0 then raise exception 'cart_empty'; end if;

  -- TAX-INCLUSIVE TOTALS — tier prices already include GST.
  if v_subtotal >= c_free_delivery_threshold then
    v_delivery_fee := 0;
  else
    v_delivery_fee := c_delivery_fee;
  end if;
  v_tax := round((v_subtotal * c_gst_rate) / (1 + c_gst_rate));
  v_total := v_subtotal + v_delivery_fee;

  v_order_no := 'TKB-'
    || lpad((1000 + floor(random()*9000))::int::text, 4, '0')
    || '-'
    || lpad((1000 + floor(random()*9000))::int::text, 4, '0');

  insert into b2b_orders (
    order_no, user_id, address_id, address_snapshot,
    status, subtotal, delivery_fee, tax, total, submitted_at
  ) values (
    v_order_no, p_user_id, p_address_id, p_address_snapshot,
    'verification_pending', v_subtotal, v_delivery_fee, v_tax, v_total, now()
  ) returning id into v_order_id;

  insert into b2b_order_items (
    order_id, product_id, name, brand, condition, image, qty, tier_label, unit_price, line_total,
    seller_id, commission_pct, commission_amount, net_to_seller
  )
  select v_order_id,
         (it->>'product_id')::uuid,
         it->>'name',
         it->>'brand',
         (it->>'condition')::product_condition,
         it->>'image',
         (it->>'qty')::int,
         it->>'tier_label',
         (it->>'unit_price')::int,
         (it->>'line_total')::int,
         (it->>'seller_id')::uuid,
         (it->>'commission_pct')::numeric,
         (it->>'commission_amount')::int,
         (it->>'net_to_seller')::int
    from jsonb_array_elements(v_items_json) it;

  update products p
     set stock = p.stock - (it->>'qty')::int
    from jsonb_array_elements(v_items_json) it
   where p.id = (it->>'product_id')::uuid;

  delete from b2b_cart_items where cart_id = v_cart_id;

  return jsonb_build_object(
    'order_id',     v_order_id,
    'order_no',     v_order_no,
    'subtotal',     v_subtotal,
    'delivery_fee', v_delivery_fee,
    'tax',          v_tax,
    'total',        v_total
  );
end;
$$;

commit;
