-- 061_seller_profile_change_requests.sql
-- Lets a seller edit their own business name, contact phone, GSTIN and PAN and
-- sends the edit to the admin panel for verification instead of applying it.
--
-- Two parts, and they exist for different reasons:
--
-- 1. sellers gains contact_phone / gst_number / pan_number.
--    These used to be read off the seller's APPROVED APPLICATION row, which is
--    a historical document — what they applied with, alongside the agreement
--    revision they accepted. Overwriting it every time a seller corrects a typo
--    in their GSTIN would falsify that record. So `sellers` now holds the LIVE,
--    admin-verified values and seller_applications keeps saying what was
--    originally applied for. Readers prefer sellers.* and fall back to the
--    application while a row is still NULL (see note on the backfill below).
--
-- 2. seller_profile_change_requests is the review queue.
--    A seller's edit lands here as 'pending'; nothing about the seller changes
--    until an admin approves it, at which point the API copies the values onto
--    `sellers`. Rejections keep the row with a reason so the seller can see why.
--
-- APPLY THIS BEFORE DEPLOYING the matching app code — the seller Account page
-- and the admin Sellers page both query seller_profile_change_requests, and
-- every query against a missing table 500s.
--
-- Idempotent: re-running is a no-op, and the backfill only fills NULLs.

begin;

-- --- 1. Live, verified identity on the seller record ----------------------

alter table sellers
  add column if not exists contact_phone text,
  add column if not exists gst_number text,
  add column if not exists pan_number text;

comment on column sellers.contact_phone is
  'Live contact phone, admin-verified. Set at approval of a seller_profile_change_requests row; backfilled from the approved application. NULL means "never changed since applying" — readers fall back to seller_applications.contact_phone.';
comment on column sellers.gst_number is
  'Live GSTIN, admin-verified. Same fallback rule as contact_phone.';
comment on column sellers.pan_number is
  'Live PAN, admin-verified. Same fallback rule as contact_phone.';

-- Backfill from each seller's approved application so the new columns start
-- out agreeing with what the app already displays. coalesce keeps any value an
-- approved change request has already written, which makes re-running safe.
update sellers s
set contact_phone = coalesce(s.contact_phone, a.contact_phone),
    gst_number    = coalesce(s.gst_number, a.gst_number),
    pan_number    = coalesce(s.pan_number, a.pan_number)
from seller_applications a
where a.user_id = s.user_id
  and a.status = 'approved';

-- --- 2. The review queue ---------------------------------------------------

create table if not exists seller_profile_change_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  -- The proposed values, in full. Stored as a complete set rather than a diff
  -- so the admin reviews exactly what the seller will end up with, and so an
  -- approval is a straight copy with no merge logic to get wrong.
  business_name text not null,
  contact_phone text not null,
  gst_number text,                              -- optional: unregistered sellers have none
  pan_number text not null,
  -- Snapshot of the values at submit time, so the admin sees before → after
  -- even if something else changed the live record in between.
  previous jsonb not null default '{}'::jsonb,
  status seller_app_status not null default 'pending',
  rejection_reason text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table seller_profile_change_requests is
  'Seller-submitted edits to business name / phone / GSTIN / PAN, awaiting admin verification. Approval copies the values onto sellers; nothing is applied before that.';

create index if not exists idx_seller_profile_changes_queue
  on seller_profile_change_requests (status, created_at desc);

create index if not exists idx_seller_profile_changes_user
  on seller_profile_change_requests (user_id, created_at desc);

-- One open request per seller. Without this a seller can spam the queue with
-- contradictory edits and whichever the admin happens to approve last wins.
create unique index if not exists uq_seller_profile_changes_one_pending
  on seller_profile_change_requests (user_id)
  where status = 'pending';

-- Match the app's design (see the RLS block at the end of schema.sql): every
-- public table has RLS off and access is enforced by the require*() guards in
-- features/{seller,admin}/auth.ts. Supabase turns RLS ON for a newly created
-- table, and "RLS on, no policy" denies everything — without this line the
-- seller's submit fails with "new row violates row-level security policy".
--
-- ⚠️  Inherits the project-wide gap schema.sql already documents: with RLS off
--     and the anon key in the browser, PostgREST is reachable directly. This
--     table holds PAN and GSTIN, the same class of data seller_applications
--     already holds, so it adds no new exposure — but it is one more reason to
--     close that gap before launch.
alter table seller_profile_change_requests disable row level security;

commit;
