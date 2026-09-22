-- 073_gstr8_drafts.sql
-- Saved working copies of a GSTR-8 return, one per tax period.
--
-- The GST portal's offline utility keeps its rows inside the .xlsm file on
-- somebody's laptop. /admin/gst/utility is that tool rebuilt in the panel, so
-- it needs the same persistence: a month's return is keyed in over days, by
-- more than one person, and a browser refresh must not lose it.
--
-- The four sheets are stored as jsonb rather than four relational tables. They
-- are a DOCUMENT being drafted, not records the app queries: nothing joins to a
-- row of Table 3, no report groups by it, and the only consumers are the grid
-- that edits it and the generator that turns it into the portal's JSON. Columns
-- would buy nothing and would have to be migrated every time GSTN adds a field
-- — which it does, as releases 7.0 (three new tables) and 7.4 (a POS column)
-- show.
--
-- One row per (gstin, financial year, month): the operator files one return per
-- period, and re-keying a period replaces the draft rather than adding another.
--
-- Service-role only, like every table since 066. This holds every seller's
-- GSTIN and turnover for a month.

begin;

create table if not exists gstr8_drafts (
  id uuid primary key default gen_random_uuid(),
  -- The operator's own GSTIN (the utility's Home sheet), not a seller's.
  gstin text not null,
  fy text not null,                       -- "2026-27"
  month text not null,                    -- "September", as the Home dropdown writes it
  -- The four sheets, each an array of row objects shaped by lib/gstr8/types.ts.
  tcs jsonb not null default '[]'::jsonb,
  unrd jsonb not null default '[]'::jsonb,
  amend jsonb not null default '[]'::jsonb,
  amend_unrd jsonb not null default '[]'::jsonb,
  -- Who last saved it, for the same reason the export is audit-logged: this is
  -- the working copy of a tax filing.
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint gstr8_drafts_period unique (gstin, fy, month),
  -- Arrays, not objects: the grid appends rows and the generator maps over them.
  constraint gstr8_drafts_shape check (
    jsonb_typeof(tcs) = 'array'
    and jsonb_typeof(unrd) = 'array'
    and jsonb_typeof(amend) = 'array'
    and jsonb_typeof(amend_unrd) = 'array'
  )
);

comment on table gstr8_drafts is
  'Working copies of a GSTR-8 return, one per (operator GSTIN, FY, month) — migration 073. The four sheets are jsonb because they are a document being drafted, not queryable records; see the migration header.';

create index if not exists gstr8_drafts_period_idx on gstr8_drafts (fy, month);

alter table gstr8_drafts enable row level security;
revoke all on gstr8_drafts from anon, authenticated;

commit;
