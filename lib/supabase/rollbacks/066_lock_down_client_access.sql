-- ROLLBACK of migration 066 — EMERGENCY USE ONLY.
--
-- This puts the database back exactly as it was before 066, which means it
-- REOPENS every hole 066 closed: anyone with the public anon key can again read
-- and change every table and call every function (mark themselves admin, mark
-- orders paid). Use it only to bring a broken site back while the real cause is
-- fixed, and re-apply 066 as soon as possible.
--
-- Not reversed: the search_path pins (harmless) and the dropped
-- verify_b2b_bank_transfer() (it referenced a table that does not exist).

drop policy if exists storefront_read on products;
drop policy if exists storefront_read on brands;
drop policy if exists storefront_read on categories;
drop policy if exists storefront_read on cms_sections;

create policy analytics_events_admin_select on analytics_events
  for select
  using (exists (
    select 1 from user_profiles up
     where up.user_id = auth.uid() and up.role = 'admin' and up.status = 'active'
  ));

grant all on all tables in schema public to anon, authenticated;
grant all on all sequences in schema public to anon, authenticated;
-- order_shipments (065) was created closed and stays closed.
revoke all on order_shipments from anon, authenticated;

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prokind in ('f', 'p')
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('grant execute on function %s to public, anon, authenticated', f);
  end loop;
end $$;

-- The tables that had RLS off before 066 (the pre-066 inventory). The five
-- that already had it on — analytics_events, demo, phone_otp_challenges,
-- search_events, verified_phones — and order_shipments keep it.
do $$
declare
  t text;
begin
  foreach t in array array[
    'addresses', 'agent_ledger', 'agent_referrals', 'agent_seller_referrals', 'agent_withdrawals',
    'agents', 'audit_logs', 'b2b_cart_items', 'b2b_carts', 'b2b_order_items', 'b2b_orders',
    'b2b_payment_receipts', 'b2b_price_tiers', 'bank_accounts', 'banners', 'brands', 'cart_items',
    'carts', 'catalog_products', 'categories', 'category_attributes', 'cms_sections',
    'coupon_redemptions', 'coupons', 'gst_rate_reference', 'offers', 'order_items', 'orders',
    'payouts', 'product_variants', 'products', 'returns', 'reviews', 'seller_applications',
    'seller_profile_change_requests', 'sellers', 'stock_ledger', 'user_profiles', 'wishlist_items'
  ]
  loop
    execute format('alter table public.%I disable row level security', t);
  end loop;
end $$;

alter default privileges for role postgres in schema public
  grant all on tables to anon, authenticated;
alter default privileges for role postgres in schema public
  grant all on sequences to anon, authenticated;
alter default privileges for role postgres in schema public
  grant execute on functions to public, anon, authenticated;
