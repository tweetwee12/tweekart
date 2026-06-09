-- Checkout phone verification: WhatsApp OTP for the delivery number.
--
-- Adds two tables:
--   verified_phones       — a (user_id, phone) is verified once, forever.
--   phone_otp_challenges  — short-lived OTP challenges (HMAC of the code only).
--
-- No RLS: this codebase disables RLS app-wide (see schema.sql) and isolates
-- users via explicit user_id filtering in server-only code. These tables are
-- never read from the browser.
--
-- Idempotent. Run once.

create table if not exists verified_phones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  phone text not null,                       -- E.164, e.g. +919876543210
  verified_at timestamptz not null default now(),
  unique (user_id, phone)
);

create index if not exists idx_verified_phones_user on verified_phones (user_id);

create table if not exists phone_otp_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  phone text not null,                       -- E.164
  code_hash text not null,                   -- HMAC-SHA256 of the 6-digit code
  expires_at timestamptz not null,
  attempts int not null default 0,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_phone_otp_user_phone
  on phone_otp_challenges (user_id, phone, created_at desc);
