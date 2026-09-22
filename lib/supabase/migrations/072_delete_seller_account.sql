-- 072_delete_seller_account.sql
--
-- delete_seller_account(p_seller_id) — remove a seller account from the admin
-- panel, in one transaction, or refuse and change nothing.
--
-- WHY THIS IS A FUNCTION AND NOT A LIST OF DELETES IN TYPESCRIPT
-- Nothing in this database points at `sellers` with a foreign key (there is not
-- one FK to sellers, user_profiles or auth.users anywhere), so Postgres will
-- neither cascade the delete nor stop a bad one. Every dependent row has to be
-- found and removed by hand, across ~20 tables. Done as a sequence of REST
-- calls, a failure halfway through leaves a half-deleted seller: products with
-- no owner, a login with no seller row. Here it is one statement — it either
-- all lands or none of it does.
--
-- WHAT IT REFUSES
-- A seller who has ever sold something is NOT deletable, and the function
-- returns {ok:false, reason:'has_sales'} without touching a row. Their
-- order_items, consignments, payouts and B2B items are the platform's financial
-- record: a GST invoice must carry the supplier's legal name and GSTIN,
-- shipment booking reads business_name + gst_number off `sellers` to put on the
-- label (features/shipping/booking.ts), and payouts settle against that row.
-- Deleting it would falsify tax records and break the customer's own order
-- page. Those sellers get suspended instead.
--
-- THE LOGIN IS A SEPARATE QUESTION
-- A seller may also have shopped as a customer. If they hold any customer
-- history (an order, a B2B order, a return) their login survives and is
-- demoted to `customer` — the seller account is gone, the person is not. Only a
-- login with no history of its own is removed outright, and even then this
-- function clears only the rows it owns: auth.users belongs to Supabase Auth
-- and is deleted by the caller through the Auth admin API after this commits.
-- `keeps_login` in the result tells the caller which case it was.
--
-- Callable by service_role only — new functions start closed (migration 066),
-- and this one is reachable exclusively through requireAdmin() in
-- app/api/admin/sellers/[id]/route.ts.

drop function if exists delete_seller_account(uuid);

create or replace function delete_seller_account(p_seller_id uuid)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  v_business_name text;
  v_seller_code   text;
  v_order_items   int;
  v_parcels       int;
  v_b2b_items     int;
  v_payouts       int;
  v_product_ids   uuid[];
  v_keeps_login   boolean;
  v_counts        jsonb := '{}'::jsonb;
  v_n             int;
begin
  select business_name, seller_code
    into v_business_name, v_seller_code
    from sellers
   where user_id = p_seller_id;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  -- Sales history — the one thing that makes a seller permanent. Counted, not
  -- merely tested, so the admin panel can say exactly what is holding them.
  select count(*) into v_order_items from order_items        where seller_id = p_seller_id;
  select count(*) into v_parcels     from order_consignments where seller_id = p_seller_id;
  select count(*) into v_b2b_items   from b2b_order_items    where seller_id = p_seller_id;
  select count(*) into v_payouts     from payouts            where seller_id = p_seller_id;

  if v_order_items + v_parcels + v_b2b_items + v_payouts > 0 then
    return jsonb_build_object(
      'ok', false,
      'reason', 'has_sales',
      'business_name', v_business_name,
      'order_items', v_order_items,
      'parcels', v_parcels,
      'b2b_items', v_b2b_items,
      'payouts', v_payouts
    );
  end if;

  select coalesce(array_agg(id), '{}'::uuid[])
    into v_product_ids
    from products
   where seller_id = p_seller_id;

  -- ---- everything hanging off this seller's listings ----------------------
  -- Carts and wishlists first: a shopper may be holding one of these listings
  -- right now, and a cart row pointing at a deleted product breaks their cart.
  delete from cart_items       where product_id = any(v_product_ids);
  get diagnostics v_n = row_count;  v_counts := v_counts || jsonb_build_object('cart_items', v_n);

  delete from b2b_cart_items   where product_id = any(v_product_ids);
  get diagnostics v_n = row_count;  v_counts := v_counts || jsonb_build_object('b2b_cart_items', v_n);

  delete from wishlist_items   where product_id = any(v_product_ids);
  get diagnostics v_n = row_count;  v_counts := v_counts || jsonb_build_object('wishlist_items', v_n);

  delete from reviews          where product_id = any(v_product_ids);
  get diagnostics v_n = row_count;  v_counts := v_counts || jsonb_build_object('reviews', v_n);

  delete from b2b_price_tiers  where product_id = any(v_product_ids);
  get diagnostics v_n = row_count;  v_counts := v_counts || jsonb_build_object('b2b_price_tiers', v_n);

  delete from stock_ledger     where product_id = any(v_product_ids);
  get diagnostics v_n = row_count;  v_counts := v_counts || jsonb_build_object('stock_ledger', v_n);

  delete from product_variants where product_id = any(v_product_ids);
  get diagnostics v_n = row_count;  v_counts := v_counts || jsonb_build_object('product_variants', v_n);

  delete from analytics_events where product_id = any(v_product_ids);
  get diagnostics v_n = row_count;  v_counts := v_counts || jsonb_build_object('analytics_events_product', v_n);

  delete from products         where seller_id = p_seller_id;
  get diagnostics v_n = row_count;  v_counts := v_counts || jsonb_build_object('products', v_n);

  -- ---- the seller side of the account ------------------------------------
  delete from offers                         where seller_id = p_seller_id;
  get diagnostics v_n = row_count;  v_counts := v_counts || jsonb_build_object('offers', v_n);

  delete from agent_seller_referrals         where seller_id = p_seller_id;
  get diagnostics v_n = row_count;  v_counts := v_counts || jsonb_build_object('agent_seller_referrals', v_n);

  delete from analytics_events               where seller_id = p_seller_id;
  get diagnostics v_n = row_count;  v_counts := v_counts || jsonb_build_object('analytics_events_seller', v_n);

  delete from seller_profile_change_requests where user_id = p_seller_id;
  get diagnostics v_n = row_count;  v_counts := v_counts || jsonb_build_object('profile_change_requests', v_n);

  delete from seller_applications            where user_id = p_seller_id;
  get diagnostics v_n = row_count;  v_counts := v_counts || jsonb_build_object('seller_applications', v_n);

  delete from gst_verification_sessions      where user_id = p_seller_id;
  get diagnostics v_n = row_count;  v_counts := v_counts || jsonb_build_object('gst_verification_sessions', v_n);

  delete from gst_verifications              where user_id = p_seller_id;
  get diagnostics v_n = row_count;  v_counts := v_counts || jsonb_build_object('gst_verifications', v_n);

  delete from sellers                        where user_id = p_seller_id;
  get diagnostics v_n = row_count;  v_counts := v_counts || jsonb_build_object('sellers', v_n);

  -- ---- the login ----------------------------------------------------------
  -- Kept (and demoted) when this person has customer history of their own;
  -- those orders and returns are records in exactly the way the sales above
  -- are, and they are addressed to this user_id.
  select exists(select 1 from orders     where user_id = p_seller_id)
      or exists(select 1 from b2b_orders where user_id = p_seller_id)
      or exists(select 1 from returns    where user_id = p_seller_id)
    into v_keeps_login;

  if v_keeps_login then
    update user_profiles set role = 'customer', status = 'active' where user_id = p_seller_id;
  else
    delete from cart_items       where cart_id in (select id from carts     where user_id = p_seller_id);
    delete from carts            where user_id = p_seller_id;
    delete from b2b_cart_items   where cart_id in (select id from b2b_carts where user_id = p_seller_id);
    delete from b2b_carts        where user_id = p_seller_id;
    delete from wishlist_items   where user_id = p_seller_id;
    delete from addresses        where user_id = p_seller_id;
    delete from reviews          where user_id = p_seller_id;
    delete from coupon_redemptions   where user_id = p_seller_id;
    delete from verified_phones      where user_id = p_seller_id;
    delete from phone_otp_challenges where user_id = p_seller_id;
    delete from analytics_events     where user_id = p_seller_id;
    delete from user_profiles        where user_id = p_seller_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'business_name', v_business_name,
    'seller_code', v_seller_code,
    'keeps_login', v_keeps_login,
    'deleted', v_counts
  );
end
$function$;

-- Belt and braces over 066's default privileges: this deletes data, so state
-- the grants rather than trusting the default to still be in place.
revoke all on function delete_seller_account(uuid) from public, anon, authenticated;
grant execute on function delete_seller_account(uuid) to service_role;
