-- 057_buy_now_seller_and_variant_backfill.sql
-- Two related defects around "who sold this line / which variant was it":
--
--   1. place_buy_now_order has never written order_items.seller_id (or the
--      commission columns). Migration 037 added those columns and taught
--      place_order / place_b2b_order to fill them, but the buy-now RPC was
--      not part of that change; migration 047 then rebuilt buy-now from
--      migration 014's body (to add variant support) and carried the gap
--      forward, with a comment calling it pre-existing and out of scope.
--      Consequence: every Buy-now order lands with seller_id = null, and
--      because the seller panel, seller earnings/payouts, the seller master
--      sheet and the admin order list all key off order_items.seller_id, the
--      order is invisible to the seller and shows "—" for Seller in admin.
--      The invoice groups the line under the platform instead of the seller.
--
--   2. Rows written before 047 (or by the pre-047 buy-now RPC) can carry
--      variant_id with a null variant_attributes snapshot, so every order
--      panel renders the line with no Colour/Size.
--
-- This migration redefines place_buy_now_order to populate seller_id +
-- commission the same way place_order does (category rate, per 044/045), and
-- backfills both gaps on existing rows.
--
-- Idempotent: CREATE OR REPLACE plus UPDATEs that converge.

begin;

-- ---------------------------------------------------------------------------
-- 1) Backfill seller_id on historical order_items (buy-now rows, and anything
--    else that predates migration 037's backfill) from the line's product.
-- ---------------------------------------------------------------------------
update order_items oi
   set seller_id = p.seller_id
  from products p
 where oi.product_id = p.id
   and oi.seller_id is null
   and p.seller_id is not null;

-- Commission for the rows just given a seller. Same formula as 044/045:
-- the product's category rate; uncategorised products stay at 0%.
update order_items oi
   set commission_pct = c.commission_pct,
       commission_amount = round(oi.line_total * c.commission_pct / 100.0)::int,
       net_to_seller = oi.line_total - round(oi.line_total * c.commission_pct / 100.0)::int
  from products p
  join categories c on c.id = p.category_id
 where oi.product_id = p.id
   and oi.commission_pct is null;

update order_items
   set commission_pct = 0,
       commission_amount = 0,
       net_to_seller = line_total
 where commission_pct is null;

-- ---------------------------------------------------------------------------
-- 2) Backfill the variant attribute snapshot where the line knows its variant
--    but never captured the attributes (pre-047 rows).
-- ---------------------------------------------------------------------------
update order_items oi
   set variant_attributes = pv.attributes
  from product_variants pv
 where oi.variant_id = pv.id
   and oi.variant_attributes is null;

-- ---------------------------------------------------------------------------
-- 3) place_buy_now_order — migration 047's body, now also resolving the
--    seller and the category commission, and writing all four columns onto
--    the order_items row exactly as place_order does.
-- ---------------------------------------------------------------------------
create or replace function place_buy_now_order(
  p_user_id uuid,
  p_product_id uuid,
  p_qty int,
  p_address_id uuid,
  p_address_snapshot jsonb,
  p_payment_method payment_method,
  p_coupon_code text default null,
  p_expires_in_minutes int default 15,
  p_variant_id uuid default null
) returns jsonb
language plpgsql
security definer
as $$
declare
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

  -- 5) Totals — TAX-INCLUSIVE (mirrors place_order after 006_tax_inclusive.sql).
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
$$;

commit;
