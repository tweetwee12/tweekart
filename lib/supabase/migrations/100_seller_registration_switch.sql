-- 100_seller_registration_switch.sql
--
-- A second switch on /admin/sellers (next to 087's GST one): whether new
-- sellers may register at all. Off = /seller/apply shows "registration is
-- closed" and /api/seller/apply refuses new applications. Existing sellers are
-- untouched — they keep logging in and selling, and a pending application
-- still gets reviewed. Default on: nothing changes until an admin turns it off.

alter table seller_signup_settings
  add column if not exists allow_seller_registration boolean not null default true;
