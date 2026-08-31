-- 047_variant_checkout.sql
-- Task 5 of the product-variants feature (migration 046 built the data model +
-- seller entry + storefront picker/cart; checkout was deliberately left
-- blocked for variant lines until this migration, to avoid touching the same
-- money-critical RPCs the concurrent commission-tracking work (037, 044) was
-- mid-flight on).
--
-- This migration:
--   1. Adds order_items.variant_attributes (jsonb snapshot — "Color: Red" style
--      display survives even if the variant row is later deleted/edited,
--      matching the existing snapshot convention on this table).
--   2. Redefines place_order (migration 044's version) to resolve price/stock
--      from the cart line's variant when set, decrementing product_variants.stock
--      instead of products.stock for those lines — the migration-046 rollup
--      trigger keeps products.stock (= sum of variants) in sync automatically.
--   3. Redefines place_buy_now_order (migration 014's version) the same way,
--      adding a new p_variant_id parameter (appended last, default null, so
--      existing callers are unaffected).
--
-- place_b2b_order is NOT touched here: no B2B storefront UI writes variant_id
-- to b2b_cart_items yet (out of scope for the storefront work), so making that
-- RPC variant-aware now would be unreachable code. Revisit alongside a B2B
-- variant picker if/when that's built.
--
-- Idempotent: CREATE OR REPLACE + ADD COLUMN IF NOT EXISTS.

begin;

alter table order_items add column if not exists variant_attributes jsonb;

-- ---------------------------------------------------------------------------
-- place_order (B2C) — same body as migration 044, now variant-aware.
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
$$;

-- ---------------------------------------------------------------------------
-- place_buy_now_order — same body as migration 014, now variant-aware. New
-- p_variant_id param appended last with a default. Adding a parameter makes
-- this a DIFFERENT signature to Postgres, so CREATE OR REPLACE alone would
-- leave the old 8-arg version behind as a stale overload — drop it first.
-- ---------------------------------------------------------------------------
drop function if exists place_buy_now_order(uuid, uuid, int, uuid, jsonb, payment_method, text, int);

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

  v_subtotal := v_effective_price * v_qty;
  v_items_json := jsonb_build_array(jsonb_build_object(
    'product_id', p_product_id,
    'variant_id', p_variant_id,
    'variant_attributes', v_variant_attributes,
    'qty',        v_qty,
    'unit_price', v_effective_price,
    'line_total', v_effective_price * v_qty,
    'name',       v_name,
    'brand',      v_brand_name,
    'condition',  v_condition::text,
    'image',      v_effective_image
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

  -- 9) Item (unchanged: buy-now order_items has never carried commission
  -- columns — that's a pre-existing gap outside this migration's scope).
  insert into order_items (order_id, product_id, variant_id, name, brand, condition, image, unit_price, qty, line_total, variant_attributes)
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
         case when (it->>'variant_id') is not null then (it->'variant_attributes') else null end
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
