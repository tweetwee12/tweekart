-- Both tables silently returned zero rows to every admin-panel query.
--
-- Root cause: they came up with row_security ENABLED and zero policies
-- attached (confirmed via pg_class.relrowsecurity / pg_policies) — neither
-- migration 034 (gst_rate_reference) nor 038 (stock_ledger) ever ran
-- `enable row level security`, so this wasn't anything either migration did;
-- it's a Postgres/Supabase-project default that applied at table-creation
-- time. With RLS on and no policy, the `authenticated` role (which is what
-- supabaseServer() queries run as) sees no rows at all — only a superuser or
-- a BYPASSRLS role (Supabase's service_role) can read/write. The symptom:
-- product_stock_movement() returned opening/sales/added=0 for every product
-- (silently falling back to defaults) and the GST rate reference manager
-- would have shown an empty list.
--
-- This codebase's established model is app-layer auth (requireAdmin() etc.),
-- not per-table RLS — see migration 025's "No RLS: ... isolates access via
-- server-only code". Disabling RLS here matches every other table
-- (products, sellers, orders, ...) instead of adding policies for just
-- these two.
--
-- NOTE: a broader sweep found several other tables in the same state
-- (catalog_products, offers, returns, search_events, agent_seller_referrals,
-- phone_otp_challenges, verified_phones, demo) — left untouched here since
-- they belong to other features; flagged separately.

alter table stock_ledger disable row level security;
alter table gst_rate_reference disable row level security;
