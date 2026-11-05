-- 101_gstin_lookups.sql
--
-- What the GST register says about a GSTIN, as fetched from gstinapi.in.
--
-- A LOOKUP, NOT A PROOF. The public register answers for any GSTIN, so a row
-- here says "this registration exists, is Active, and belongs to <legal name>"
-- — never "the applicant owns it". Ownership is still migration 070's OTP
-- handshake (gst_verifications), which needs a GSP contract and is switched
-- off (087). Until then this is what stops a seller applying with a cancelled,
-- suspended or made-up GSTIN, and what puts the registered legal name in front
-- of the admin reviewing the application.
--
-- One row per GSTIN, shared by every account that types it: each call costs a
-- paid credit, so the seller form, the apply route and the admin review all
-- read this cache before calling out. `found = false` rows record "the register
-- has no such GSTIN" (those calls are free, but caching them stops a form
-- re-asking on every keystroke). Upstream failures are never stored.
--
-- `requested_by` + `checked_at` back the per-account daily cap on fresh
-- lookups, so a signed-in user cannot spend the credit balance by feeding the
-- seller form GSTINs.
--
-- Service-role only, like every table since 066: RLS on, no client grants.

create table if not exists gstin_lookups (
  gstin              text primary key check (gstin ~ '^[0-9]{2}[A-Z0-9]{13}$'),
  found              boolean not null,
  legal_name         text,
  trade_name         text,
  -- As the register words it: Active, Cancelled, Suspended, …
  status             text,
  taxpayer_type      text,
  constitution       text,
  registration_date  date,
  cancellation_date  date,
  -- The register's own state code. Normally the GSTIN's first two digits.
  state_code         text,
  address            text,
  pincode            text,
  block_status       text,
  -- Which service answered. Only 'gstinapi' today.
  source             text not null default 'gstinapi',
  -- The provider's whole `data` object, for fields not promoted to columns.
  raw                jsonb,
  requested_by       uuid,
  checked_at         timestamptz not null default now()
);

create index if not exists gstin_lookups_requested_by_idx
  on gstin_lookups (requested_by, checked_at desc);

alter table gstin_lookups enable row level security;
revoke all on gstin_lookups from anon, authenticated;
