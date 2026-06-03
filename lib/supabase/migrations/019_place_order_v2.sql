-- Marketplace Phase 4: place_order_v2 — B2C cart checkout that resolves the
-- lowest in-stock approved/visible OFFER per catalog product, locks it, prices
-- and decrements THAT offer. ADDITIVE: a NEW function alongside place_order
-- (006), which is left untouched. Idempotent (CREATE OR REPLACE).
--
-- GST is INCLUSIVE — the coupon block, tax-inclusive totals, COD checks,
-- order-number generation, orders insert, coupon redemption, cart clear and
-- return shape are copied VERBATIM from place_order in 006_tax_inclusive.sql.
-- The only structural change is: lines are keyed by catalog_product_id and
-- each resolves to the cheapest live offer (price asc, created_at asc — matches
-- catalog_effective_offers in 018).

-- Make order_items accept offers. ADDITIVE / nullable so the legacy place_order
-- (which writes product_id) path is unchanged, and v2 (which writes offer_id and
-- leaves product_id null) is permitted. seller_id already exists (017) — the
-- if-not-exists add is a no-op kept for spec completeness.
alter table order_items add column if not exists offer_id uuid;
alter table order_items add column if not exists seller_id uuid;
alter table order_items alter column product_id drop not null;

create or replace function place_order_v2(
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
  -- v2: resolved offer for the current line.
  v_offer_id uuid;
  v_seller_id uuid;
  v_price int;
  v_stock int;
begin
  select id into v_cart_id from carts where user_id = p_user_id limit 1;
  if v_cart_id is null then raise exception 'cart_empty'; end if;

  -- Resolve each cart line to the lowest in-stock B2C offer and lock that offer row.
  for v_item in
    select ci.catalog_product_id, ci.qty,
           cp.name, cp.images, cp.condition,
           (select b.name from brands b where b.id = cp.brand_id) as brand_name
      from cart_items ci
      join catalog_products cp on cp.id = ci.catalog_product_id
     where ci.cart_id = v_cart_id and ci.catalog_product_id is not null
     order by ci.catalog_product_id
  loop
    if v_item.catalog_product_id is null then continue; end if;

    -- Cheapest live offer for this product, locked so a concurrent order can't steal stock.
    -- Gate on the catalog product's own status too (mirrors place_buy_now_order_v2): a
    -- rejected/inactive catalog product must not be sellable even if a live offer exists.
    select o.id, o.seller_id, o.price, o.stock
      into v_offer_id, v_seller_id, v_price, v_stock
      from offers o
      join catalog_products cp on cp.id = o.catalog_product_id
     where o.catalog_product_id = v_item.catalog_product_id
       and o.approval_status = 'approved' and o.visible = true and o.stock > 0
       and cp.approval_status = 'approved' and cp.active = true
     order by o.price asc, o.created_at asc
     limit 1
     for update of o;

    if not found then raise exception 'unavailable:%', v_item.catalog_product_id; end if;
    if v_stock < v_item.qty then raise exception 'insufficient_stock:%', v_item.catalog_product_id; end if;
    if (select cod_available from offers where id = v_offer_id) = false then v_all_cod := false; end if;

    v_subtotal := v_subtotal + (v_price * v_item.qty);
    v_items_json := v_items_json || jsonb_build_object(
      'offer_id',   v_offer_id,
      'seller_id',  v_seller_id,
      'qty',        v_item.qty,
      'unit_price', v_price,
      'line_total', v_price * v_item.qty,
      'name',       v_item.name,
      'brand',      v_item.brand_name,
      'condition',  v_item.condition::text,
      'image',      coalesce((v_item.images)[1], null)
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

  -- TAX-INCLUSIVE TOTALS
  --   subtotal is already GST-inclusive (sum of price × qty).
  --   tax is the *extracted* GST share, recorded for the invoice only.
  --   total = afterDiscount + delivery_fee (no additive tax).
  v_after_discount := greatest(0, v_subtotal - v_discount);
  if v_free_ship or v_after_discount <= 0 or v_after_discount >= c_free_delivery_threshold then
    v_delivery_fee := 0;
  else
    v_delivery_fee := c_delivery_fee;
  end if;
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

  update offers o
     set stock = o.stock - (it->>'qty')::int
    from jsonb_array_elements(v_items_json) it
   where o.id = (it->>'offer_id')::uuid;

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
