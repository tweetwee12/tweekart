-- 108_gst_disputes.sql
--
-- Sellers raising a TCS / GST mismatch with Tweekart.
--
-- A seller checks the TCS Tweekart reports against their GSTIN in their own
-- GSTR-2B, and the figures do not always agree: a parcel missing from a month,
-- a different amount, TCS taken while they had no GSTIN. Until now the only
-- way to say so was outside the platform, and nobody could see how many such
-- complaints were open. Support tickets (094) are the customer's — their
-- topics and author roles are customer ones — so a seller's tax dispute is its
-- own record, keyed by the return period it is about.
--
-- One row per dispute. The seller writes the description (and, optionally,
-- the figure they expected); an admin answers in `admin_reply` and closes it
-- as resolved or rejected. Both sides see the same row: the seller on
-- /seller/gst, the admin on /admin/gst/reconciliation.
--
-- Service-role only, like every table since 066: RLS on, no client grants.

begin;

create sequence if not exists gst_dispute_seq start 1001;

create table if not exists gst_disputes (
  id              uuid primary key default gen_random_uuid(),
  case_no         text not null unique default ('GSTD-' || nextval('gst_dispute_seq')::text),
  seller_id       uuid not null,
  -- The return period the complaint is about (GSTR-8 month).
  period_year     int  not null check (period_year between 2017 and 2100),
  period_month    int  not null check (period_month between 1 and 12),
  -- Optional: the one order it is about.
  order_id        uuid references orders(id) on delete set null,
  kind            text not null check (kind in ('tcs_amount', 'missing_parcel', 'not_in_gstr2b', 'wrong_gstin', 'other')),
  -- What the seller says the figure should be, when they have one.
  claimed_amount  numeric(12, 2) check (claimed_amount is null or claimed_amount >= 0),
  description     text not null check (length(btrim(description)) between 10 and 2000),
  status          text not null default 'open' check (status in ('open', 'resolved', 'rejected')),
  admin_reply     text check (admin_reply is null or length(admin_reply) <= 2000),
  resolved_by     uuid,
  resolved_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- Closed means answered: a resolution or rejection always says why.
  constraint gst_disputes_closed_has_reply check (status = 'open' or length(btrim(coalesce(admin_reply, ''))) > 0)
);

create index if not exists gst_disputes_status_idx on gst_disputes (status, created_at desc);
create index if not exists gst_disputes_seller_idx on gst_disputes (seller_id, created_at desc);

comment on table gst_disputes is
  'A seller''s TCS/GST mismatch complaint for a return period, and the admin''s answer — migration 108.';

alter table gst_disputes enable row level security;
revoke all on gst_disputes from anon, authenticated;
revoke all on sequence gst_dispute_seq from anon, authenticated;

commit;
