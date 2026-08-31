-- 031: capture a GST number for B2B buyers.
-- Nothing collects this today — the B2B account page tells buyers to email
-- business name/GSTIN/PAN updates to b2b@tweekart.com, so admin has no record
-- of it. Recorded on user_profiles (mirrors the existing lightweight
-- b2b_account_manager field) and edited by admin from the B2B buyer master
-- sheet (features/admin/server/b2bBuyers.ts).

alter table user_profiles add column if not exists gst_number text;
