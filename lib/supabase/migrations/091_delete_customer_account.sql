-- 091_delete_customer_account.sql
--
-- A customer deleting their own account — required by Google Play for any app
-- with sign-in (in the app and from a web page). One function, one
-- transaction, like delete_seller_account() (072): nothing here has a foreign
-- key to auth.users or user_profiles, so every table is cleared by hand.
--
-- Removed: profile, carts, wishlist, saved addresses, reviews, coupon
-- redemptions, verified phones and OTP challenges, analytics rows. The login
-- itself (auth.users) is deleted by the calling route; push tokens,
-- notifications, notification prefs and push events go with it (on delete
-- cascade, 077–081).
--
-- Kept: orders, their items, parcels, shipments, returns and payments. They are
-- tax records (GST invoices must be retained) and sellers' sales; the privacy
-- policy says so. They stay addressed to a user id that no longer signs in.
--
-- Refused:
--   not_a_customer  sellers, agents, B2B buyers and admins — support handles
--                   those (a seller's account is 072's job)
--   open_orders     an order still on its way, or awaiting payment
--   open_returns    a return not yet refunded or rejected
--
-- Service role only (066); the route calls it for the signed-in user alone.

create or replace function delete_customer_account(p_user_id uuid)
returns jsonb
language plpgsql
as $$
declare
  v_role    text;
  v_open    int;
  v_returns int;
  n         int;
  v_deleted jsonb := '{}'::jsonb;
begin
  select role into v_role from user_profiles where user_id = p_user_id;
  if v_role is not null and v_role <> 'customer' then
    return jsonb_build_object('ok', false, 'reason', 'not_a_customer', 'role', v_role);
  end if;

  select count(*) into v_open from orders
   where user_id = p_user_id
     and status in ('pending_payment', 'placed', 'confirmed', 'packed', 'shipped');
  if v_open > 0 then
    return jsonb_build_object('ok', false, 'reason', 'open_orders', 'count', v_open);
  end if;

  select count(*) into v_returns from returns
   where user_id = p_user_id and status in ('requested', 'approved', 'received');
  if v_returns > 0 then
    return jsonb_build_object('ok', false, 'reason', 'open_returns', 'count', v_returns);
  end if;

  delete from cart_items where cart_id in (select id from carts where user_id = p_user_id);
  get diagnostics n = row_count; v_deleted := v_deleted || jsonb_build_object('cart_items', n);
  delete from carts where user_id = p_user_id;
  delete from wishlist_items where user_id = p_user_id;
  get diagnostics n = row_count; v_deleted := v_deleted || jsonb_build_object('wishlist_items', n);
  delete from addresses where user_id = p_user_id;
  get diagnostics n = row_count; v_deleted := v_deleted || jsonb_build_object('addresses', n);
  delete from reviews where user_id = p_user_id;
  get diagnostics n = row_count; v_deleted := v_deleted || jsonb_build_object('reviews', n);
  delete from coupon_redemptions where user_id = p_user_id;
  delete from verified_phones where user_id = p_user_id;
  get diagnostics n = row_count; v_deleted := v_deleted || jsonb_build_object('verified_phones', n);
  delete from phone_otp_challenges where user_id = p_user_id;
  delete from analytics_events where user_id = p_user_id;
  delete from user_profiles where user_id = p_user_id;

  return jsonb_build_object('ok', true, 'deleted', v_deleted);
end;
$$;

revoke all on function delete_customer_account(uuid) from public, anon, authenticated;
