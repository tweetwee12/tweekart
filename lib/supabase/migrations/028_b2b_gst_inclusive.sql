-- 028_b2b_gst_inclusive.sql
-- Reconcile B2B checkout to GST-INCLUSIVE pricing, matching the storefront
-- (place_order) and the design-system rule. The previously-deployed
-- place_b2b_order (migration 004) added 18% GST *on top* of tier prices and set
-- total = subtotal + delivery + tax. This restores the tax-inclusive variant
-- authored in 006_tax_inclusive.sql (which was never applied for B2B): tier
-- prices already include GST, so tax is EXTRACTED from the subtotal and the
-- total is subtotal + delivery (no tax added). Keep features/b2b/cart.ts in
-- lockstep (it does the same extraction for the cart preview).
--
-- Only place_b2b_order changes; everything else (locks, tier resolution by
-- highest min_qty, stock decrement, cart clear, restore_b2b_order_stock) is
-- unchanged. Historical orders keep their stored totals.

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
