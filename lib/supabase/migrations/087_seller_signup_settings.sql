-- 087_seller_signup_settings.sql
--
-- One switch on /admin/sellers: whether a new seller must prove their GSTIN
-- through GSTN's OTP handshake (migration 070) before they can apply.
--
-- It exists because that handshake needs a GSP contract before it works in
-- production, and until then it kept seller signup closed. With the switch off
-- a GSTIN is still required and still format- and PAN-checked, but the OTP
-- proof is not; the application is stamped gst_verified_at = null so the admin
-- reviewing it can see it was not proved. Default on: nothing changes until an
-- admin turns it off.
--
-- A singleton row, like finance_settings (083). Service-role only (066).

create table if not exists seller_signup_settings (
  id                        int primary key default 1 check (id = 1),
  require_gst_verification  boolean not null default true,
  updated_at                timestamptz not null default now(),
  updated_by                uuid
);

insert into seller_signup_settings (id) values (1) on conflict (id) do nothing;

alter table seller_signup_settings enable row level security;
revoke all on seller_signup_settings from anon, authenticated;
