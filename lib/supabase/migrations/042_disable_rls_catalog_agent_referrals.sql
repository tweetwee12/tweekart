-- Same root cause and fix as migrations 040/041 (RLS enabled with zero
-- policies at table-creation time — see 040 for the full explanation).
--
-- catalog_products: the live /admin/catalog "Catalog" page (features/admin/
-- catalog.ts, supabaseServer()) has never been able to create a row here —
-- confirmed via a rolled-back test INSERT as the `authenticated` role,
-- which failed with "new row violates row-level security policy". Explains
-- why the table has zero rows in production despite the feature existing.
-- offers is the same marketplace-v2 table family (migration 017) — no code
-- path queries it today, but fixed alongside catalog_products for
-- consistency rather than leaving a known-broken sibling table.
--
-- agent_seller_referrals: redeemSellerReferralCode() (features/agent/
-- server.ts, supabaseServer()) runs on every seller-application approval
-- that carries a referral code, but every INSERT has silently failed the
-- same way — the failure is caught and doesn't block the approval (by
-- design, see the decide route), so agents have never actually been
-- credited for a referred seller. Also confirmed via a rolled-back test
-- INSERT.

alter table catalog_products disable row level security;
alter table offers disable row level security;
alter table agent_seller_referrals disable row level security;
