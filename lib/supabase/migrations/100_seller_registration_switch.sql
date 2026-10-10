-- 100_seller_registration_switch.sql
--
-- A second switch on /admin/sellers (next to 087's GST one): whether new
-- sellers may create their account with email + password. Off = seller
-- accounts are Google only: the seller sign-up page hides the email form and
-- /api/seller/apply refuses an account without a Google identity. Existing
-- sellers are untouched and keep signing in with email. Default on.

alter table seller_signup_settings
  add column if not exists allow_seller_registration boolean not null default true;
