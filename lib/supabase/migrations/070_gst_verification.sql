-- 070_gst_verification.sql
-- GSTIN ownership verification via the GST portal's own OTP, and the "one
-- verified GSTIN per seller, one seller per GSTIN" lock built on top of it.
--
-- WHY THE OTP IS THE GOVERNMENT'S, NOT OURS
-- There is no public API that tells a third party "this GSTIN belongs to the
-- person in front of you". The GSTN public Search Taxpayer API returns a
-- business's details for ANY GSTIN — anyone holding an invoice can read them,
-- so matching against it proves nothing about ownership. The only proof GSTN
-- issues is its taxpayer authentication handshake: the holder enables
-- My Profile -> Manage API Access on gst.gov.in, we send OTPREQUEST for their
-- GST portal username, GSTN texts and emails an OTP to the contacts registered
-- against that GSTIN, and returning it yields an auth token. Holding that token
-- means the applicant controls the GST account. That is what this table records.
--
-- TWO TABLES, TWO LIFETIMES
-- 1. gst_verification_sessions — the in-flight handshake, minutes long.
--    It exists only because OTPREQUEST and AUTHTOKEN are two separate HTTP
--    calls and the app_key generated for the first has to survive until the
--    second. Serverless gives us no memory between them (and no sticky
--    instance), so it goes here and is deleted on success.
-- 2. gst_verifications — the durable proof, one row per seller.
--
-- THE LOCK THE USER ASKED FOR
--    primary key (user_id) => a seller has at most one verified GSTIN, ever.
--                             A second verification overwrites nothing; the
--                             insert simply conflicts.
--    unique (gstin)         => a GSTIN can back at most one Tweekart account,
--                             so the same registration cannot be spread across
--                             several seller logins.
-- Both are database constraints rather than app checks on purpose: this is the
-- identity payouts and GST returns are filed against, and two concurrent
-- requests must not be able to slip past a read-then-write check.
--
-- Service-role only, like every table since 066.

begin;

-- --- 1. The short-lived OTP handshake -------------------------------------

create table if not exists gst_verification_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  gstin text not null,
  -- The GST portal username the OTP was requested for. Kept so the AUTHTOKEN
  -- call replays exactly what OTPREQUEST used — GSTN rejects the pair
  -- otherwise — and so the seller cannot switch username mid-handshake.
  gst_username text not null,
  -- The AES-256 session key we generated and sent (RSA-encrypted) to GSTN.
  -- It encrypts the OTP on the way back and decrypts the SEK GSTN returns, so
  -- it is a secret with a ten-minute life. It never leaves the server: no API
  -- route returns it and no client role can read this table.
  app_key text not null,
  -- GSTN's transaction id for the handshake, echoed on both calls and kept on
  -- the verified row for audit.
  txn text not null,
  -- Wrong codes burn attempts; five and the session is spent. Without this the
  -- OTP is a six-digit secret open to unlimited guessing.
  attempts smallint not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes'
);

-- One open handshake per seller: starting a new one replaces the old (the
-- feature module deletes before inserting), so a stale app_key can never be
-- used against a fresh OTP.
create unique index if not exists gst_verification_sessions_user_idx
  on gst_verification_sessions (user_id);

comment on table gst_verification_sessions is
  'In-flight GSTN OTP handshakes (migration 070). Holds the AES app_key between OTPREQUEST and AUTHTOKEN. Rows live ~10 minutes and are deleted on success; sweep with delete where expires_at < now().';

alter table gst_verification_sessions enable row level security;
revoke all on gst_verification_sessions from anon, authenticated;

-- --- 2. The durable proof -------------------------------------------------

create table if not exists gst_verifications (
  -- One verified GSTIN per user. See the header: this is the "cannot add an
  -- extra GST number" rule, enforced by the key itself.
  user_id uuid primary key,
  gstin text not null unique,
  gst_username text not null,
  -- Business identity as GSTN returned it at verification time. Stored rather
  -- than re-fetched so an admin reviewing the application months later sees
  -- what was true when the seller was let in, and so a later cancellation of
  -- the registration does not silently rewrite history.
  legal_name text,
  trade_name text,
  constitution text,
  taxpayer_type text,
  registration_date text,
  principal_address text,
  gstn_status text,
  -- Which adapter proved it ('gstn', or 'mock' in local dev). A production
  -- row that says 'mock' is a misconfiguration, and being able to see that in
  -- one query is the point.
  provider text not null,
  txn text,
  verified_at timestamptz not null default now()
);

comment on table gst_verifications is
  'Proof that a seller controls the GST account behind a GSTIN (migration 070), obtained through GSTN taxpayer OTP authentication. One row per user (no second GSTIN) and one per GSTIN (no shared registration).';
comment on column gst_verifications.gst_username is
  'The gst.gov.in portal username that completed the OTP handshake. Not a credential — we never receive or store their password.';

alter table gst_verifications enable row level security;
revoke all on gst_verifications from anon, authenticated;

-- --- 3. Surfacing it on the records that already carry a GSTIN ------------

-- seller_applications.gst_number stays the applied-for value (see 061's note
-- on why that row is historical); this stamps WHEN it was proven, so admin
-- review can tell a verified application from a legacy unverified one.
alter table seller_applications add column if not exists gst_verified_at timestamptz;
alter table sellers add column if not exists gst_verified_at timestamptz;

comment on column sellers.gst_verified_at is
  'When this seller last proved control of sellers.gst_number through GSTN OTP (migration 070). NULL = applied before verification existed, or admin set the GSTIN by hand.';

-- Backfill: sellers who already hold a verified row (re-running this migration
-- after the feature has been live) get their stamp without re-verifying.
update sellers s
set gst_verified_at = v.verified_at
from gst_verifications v
where v.user_id = s.user_id
  and s.gst_verified_at is null;

commit;
