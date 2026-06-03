-- Marketplace Phase 4: place_buy_now_order_v2 — single-product "Buy Now" that
-- resolves the lowest in-stock approved/visible OFFER for a CATALOG product,
-- locks it, prices and decrements THAT offer. ADDITIVE: a NEW function alongside
-- place_buy_now_order (014), which is left untouched. Idempotent (CREATE OR REPLACE).
--
-- GST is INCLUSIVE — the coupon block, tax-inclusive totals, COD checks,
-- order-number generation, orders insert, coupon redemption and return shape are
-- copied VERBATIM from place_buy_now_order in 014_buy_now.sql. The only structural
-- change is: instead of locking a single products row, it resolves the cheapest
-- live offer for the catalog product (price asc, created_at asc — matches
-- place_order_v2 in 019 and catalog_effective_offers in 018), keys the order_item
-- by offer_id (matching 019's column list) and decrements offers (not products).
--
-- It NEVER touches cart_items / carts, so a customer's existing cart is left
-- untouched. Stock restock for abandoned buy-now orders is handled by the existing
-- cancel_expired_orders cron (they carry the same expires_at + pending status).
--
-- Run order: apply once, after 014 + 017 + 018 + 019. Idempotent (CREATE OR REPLACE).

create or replace function place_buy_now_order_v2(
  p_user_id uuid,
  p_catalog_product_id uuid,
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

  -- Resolved offer snapshot.
  v_offer_id uuid;
  v_seller_id uuid;
  v_price int;
  v_stock int;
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
  -- 1) Resolve + lock the lowest in-stock B2C offer for this catalog product.
  select o.id, o.seller_id, o.price, o.stock, o.cod_available,
         cp.name, cp.images, cp.condition,
         (select b.name from brands b where b.id = cp.brand_id)
    into v_offer_id, v_seller_id, v_price, v_stock, v_cod,
         v_name, v_images, v_condition, v_brand_name
    from offers o
    join catalog_products cp on cp.id = o.catalog_product_id
   where o.catalog_product_id = p_catalog_product_id
     and o.approval_status = 'approved' and o.visible = true and o.stock > 0
     and cp.approval_status = 'approved' and cp.active = true
   order by o.price asc, o.created_at asc
   limit 1
   for update of o;

  if not found then raise exception 'unavailable:%', p_catalog_product_id; end if;

  -- 2) Clamp qty to [1, stock].
  v_qty := greatest(1, coalesce(p_qty, 1));
  if v_stock < v_qty then raise exception 'insufficient_stock:%', p_catalog_product_id; end if;
  if v_cod = false then v_all_cod := false; end if;

  v_subtotal := v_price * v_qty;
  v_items_json := jsonb_build_array(jsonb_build_object(
    'offer_id',   v_offer_id,
    'seller_id',  v_seller_id,
    'qty',        v_qty,
    'unit_price', v_price,
    'line_total', v_price * v_qty,
    'name',       v_name,
    'brand',      v_brand_name,
    'condition',  v_condition::text,
    'image',      coalesce(v_images[1], null)
  ));

  -- 3) Coupon validation (mirrors place_order / features/coupons/server.ts).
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

  -- 4) Totals — TAX-INCLUSIVE (mirrors place_order after 006_tax_inclusive.sql).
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

  -- 5) COD eligibility (re-checked here so client can't bypass)
  if p_payment_method = 'cod' then
    if not v_all_cod then raise exception 'cod_ineligible:items'; end if;
    if v_total > c_cod_max then raise exception 'cod_ineligible:cap'; end if;
  end if;

  -- 6) Order number
  v_order_no := 'TK-'
    || lpad((1000 + floor(random()*9000))::int::text, 4, '0')
    || '-'
    || lpad((1000 + floor(random()*9000))::int::text, 4, '0');

  -- 7) Insert order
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

  -- 8) Item — offer-keyed (matches place_order_v2 in 019).
  insert into order_items (order_id, offer_id, seller_id, name, brand, condition, image, unit_price, qty, line_total)
  select v_order_id,
         (it->>'offer_id')::uuid,
         (it->>'seller_id')::uuid,
         it->>'name',
         it->>'brand',
         (it->>'condition')::product_condition,
         it->>'image',
         (it->>'unit_price')::int,
         (it->>'qty')::int,
         (it->>'line_total')::int
    from jsonb_array_elements(v_items_json) it;

  -- 9) Stock decrement on the locked offer (atomic with the lock from step 1)
  update offers set stock = stock - v_qty where id = v_offer_id;

  -- 10) Coupon redemption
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
