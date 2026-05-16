-- B2B checkout hardening — mirrors the B2C checkout RPC for the bank-transfer
-- ordering flow.
--
-- Adds: place_b2b_order (atomic order creation under row lock) and
-- restore_b2b_order_stock (used when admin rejects the payment receipt or
-- cancels a B2B order).
--
-- No payment expiry RPC here — B2B uses async bank-transfer + admin review,
-- not a Razorpay-style fast timeout. Cancellations are admin-driven only.
--
-- Idempotent. Run once.

-- ---------------------------------------------------------------------------
-- place_b2b_order — atomic creation under row lock.
--   * SELECT … FOR UPDATE on every product in the cart.
--   * Re-validates approval/visibility/b2b_available/stock and MOQ.
--   * Resolves the active tier for each line at the current qty (a qty change
--     since cart load may move the line into a different tier).
--   * Recomputes totals server-side using the same constants as
--     features/b2b/cart.ts.
--   * Decrements stock, inserts order + items, clears the cart.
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
  -- These must match features/b2b/cart.ts.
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
begin
  -- 1) Find cart
  select id into v_cart_id from b2b_carts where user_id = p_user_id;
  if v_cart_id is null then raise exception 'cart_empty'; end if;

  -- 2) Lock products in a deterministic order to avoid deadlocks.
  perform 1
    from b2b_cart_items ci
    join products p on p.id = ci.product_id
   where ci.cart_id = v_cart_id
   order by p.id
     for update of p;

  -- 3) Validate + resolve tier + collect line snapshots
  for v_item in
    select ci.product_id, ci.qty,
           p.stock, p.approval_status, p.visible, p.b2b_available, p.b2b_moq,
           p.name, p.images, p.condition,
           (select b.name from brands b where b.id = p.brand_id) as brand_name
      from b2b_cart_items ci
      join products p on p.id = ci.product_id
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

    -- Resolve active tier for this qty. Pick the most specific match —
    -- the band with the highest min_qty that contains the qty.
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

    v_subtotal := v_subtotal + (v_tier.unit_price * v_item.qty);
    v_items_json := v_items_json || jsonb_build_object(
      'product_id', v_item.product_id,
      'qty',        v_item.qty,
      'unit_price', v_tier.unit_price,
      'line_total', v_tier.unit_price * v_item.qty,
      'name',       v_item.name,
      'brand',      v_item.brand_name,
      'condition',  v_item.condition::text,
      'image',      coalesce((v_item.images)[1], null),
      'tier_label', v_tier.label
    );
  end loop;

  if v_subtotal = 0 then raise exception 'cart_empty'; end if;

  -- 4) Totals
  if v_subtotal >= c_free_delivery_threshold then
    v_delivery_fee := 0;
  else
    v_delivery_fee := c_delivery_fee;
  end if;
  v_tax := round(v_subtotal * c_gst_rate);
  v_total := v_subtotal + v_delivery_fee + v_tax;

  -- 5) Order number
  v_order_no := 'TKB-'
    || lpad((1000 + floor(random()*9000))::int::text, 4, '0')
    || '-'
    || lpad((1000 + floor(random()*9000))::int::text, 4, '0');

  -- 6) Insert order
  insert into b2b_orders (
    order_no, user_id, address_id, address_snapshot,
    status, subtotal, delivery_fee, tax, total, submitted_at
  ) values (
    v_order_no, p_user_id, p_address_id, p_address_snapshot,
    'verification_pending', v_subtotal, v_delivery_fee, v_tax, v_total, now()
  ) returning id into v_order_id;

  -- 7) Items
  insert into b2b_order_items (order_id, product_id, name, brand, condition, image, qty, tier_label, unit_price, line_total)
  select v_order_id,
         (it->>'product_id')::uuid,
         it->>'name',
         it->>'brand',
         (it->>'condition')::product_condition,
         it->>'image',
         (it->>'qty')::int,
         it->>'tier_label',
         (it->>'unit_price')::int,
         (it->>'line_total')::int
    from jsonb_array_elements(v_items_json) it;

  -- 8) Decrement stock atomically with the lock held in step 2.
  update products p
     set stock = p.stock - (it->>'qty')::int
    from jsonb_array_elements(v_items_json) it
   where p.id = (it->>'product_id')::uuid;

  -- 9) Clear the cart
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

-- ---------------------------------------------------------------------------
-- restore_b2b_order_stock — call when admin rejects the receipt or cancels
-- a B2B order. Idempotent: a 'restored' guard column prevents double-restore.
-- ---------------------------------------------------------------------------

alter table b2b_orders add column if not exists stock_restored_at timestamptz;

create or replace function restore_b2b_order_stock(
  p_b2b_order_id uuid
) returns boolean
language plpgsql
security definer
as $$
declare
  v_restored timestamptz;
begin
  select stock_restored_at into v_restored from b2b_orders where id = p_b2b_order_id;
  if v_restored is not null then return false; end if;

  update products p
     set stock = p.stock + oi.qty
    from b2b_order_items oi
   where oi.order_id = p_b2b_order_id and p.id = oi.product_id;

  update b2b_orders set stock_restored_at = now() where id = p_b2b_order_id;
  return true;
end;
$$;
