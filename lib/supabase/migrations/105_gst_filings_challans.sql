-- 105_gst_filings_challans.sql
--
-- What was actually FILED and PAID, beside what the working sheet derives.
--
-- /admin/gst derives a month's GSTR-8 from parcels every time it is read, and
-- /admin/gst/utility holds the editable draft (073). Neither records the
-- outcome: whether the return went in, under which ARN, on what date, and
-- which challans paid the tax. Without that there is no way to say a month is
-- done, to compare what was filed with what the orders now say, or to work out
-- interest and late fee — so this migration adds the two records the GST
-- portal hands back:
--
--   gst_filings   one row per (return, operator registration state, month):
--                 the ARN and date off the acknowledgement, the tax heads as
--                 filed, and a snapshot of the working sheet at that moment.
--   gst_challans  one row per PMT-06 challan: CPIN (portal), CIN (bank), the
--                 deposit date and the amounts per head.
--
-- Recording a filing LOCKS the period. A filed GSTR-8 cannot be revised on the
-- portal — corrections go in a later month's Table 4 — so the draft that was
-- filed must stop changing. The lock is enforced here, by a trigger on
-- gstr8_drafts, not only in the app: the monthly cron, the grid and "Fill from
-- orders" all write through the same table. Unlocking is an explicit act with
-- a reason (audit-logged by the app).
--
-- Per state, because TCS registration is per state: an operator registers
-- (REG-07) in every state where suppliers on the platform are located, and
-- files one GSTR-8 per registration.
--
-- Service-role only, like every table since 066: RLS on, no client grants.

begin;

create table if not exists gst_filings (
  id             uuid primary key default gen_random_uuid(),
  return_type    text not null default 'GSTR-8' check (return_type in ('GSTR-8')),
  -- The operator's own TCS registration this return was filed under.
  state_code     text not null check (state_code ~ '^[0-9]{2}$'),
  gstin          text not null check (gstin ~ '^[0-9]{2}[A-Z0-9]{13}$'),
  period_year    int  not null check (period_year between 2017 and 2100),
  period_month   int  not null check (period_month between 1 and 12),
  -- Acknowledgement Reference Number, as the portal prints it.
  arn            text not null check (arn ~ '^[A-Z0-9]{10,20}$'),
  filed_on       date not null,
  -- The tax heads as filed, typed off the acknowledgement. Compared on the
  -- page with what the orders say now, so a later return or a late-delivered
  -- parcel shows up as a difference instead of silently disagreeing.
  filed_net      numeric(14, 2) not null default 0,
  filed_igst     numeric(14, 2) not null default 0 check (filed_igst >= 0),
  filed_cgst     numeric(14, 2) not null default 0 check (filed_cgst >= 0),
  filed_sgst     numeric(14, 2) not null default 0 check (filed_sgst >= 0),
  -- What the working sheet derived at the moment the filing was recorded.
  generated      jsonb not null default '{}'::jsonb,
  note           text check (note is null or length(note) <= 2000),
  locked_at      timestamptz,
  locked_by      uuid,
  unlocked_at    timestamptz,
  unlocked_by    uuid,
  unlock_reason  text check (unlock_reason is null or length(unlock_reason) <= 1000),
  filed_by       uuid not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint gst_filings_period unique (return_type, state_code, period_year, period_month),
  -- A GSTIN's first two digits are its state; a filing under one state's
  -- registration recorded against another would put it in the wrong row.
  constraint gst_filings_gstin_state check (left(gstin, 2) = state_code)
);

comment on table gst_filings is
  'Returns actually filed (ARN, date, tax heads as filed) per operator TCS registration state and month — migration 105. A row with locked_at set freezes that month''s gstr8_drafts.';

create table if not exists gst_challans (
  id             uuid primary key default gen_random_uuid(),
  state_code     text not null check (state_code ~ '^[0-9]{2}$'),
  gstin          text not null check (gstin ~ '^[0-9]{2}[A-Z0-9]{13}$'),
  -- The return period the deposit is for.
  period_year    int  not null check (period_year between 2017 and 2100),
  period_month   int  not null check (period_month between 1 and 12),
  -- Common Portal Identification Number: 14 digits, generated with the challan.
  cpin           text not null unique check (cpin ~ '^[0-9]{14}$'),
  -- Challan Identification Number, from the bank once paid. Format varies by
  -- payment mode, so only its alphabet is checked.
  cin            text check (cin is null or cin ~ '^[A-Z0-9]{10,25}$'),
  bank_ref       text check (bank_ref is null or length(bank_ref) <= 40),
  deposited_on   date not null,
  tax_igst       numeric(14, 2) not null default 0 check (tax_igst >= 0),
  tax_cgst       numeric(14, 2) not null default 0 check (tax_cgst >= 0),
  tax_sgst       numeric(14, 2) not null default 0 check (tax_sgst >= 0),
  interest       numeric(14, 2) not null default 0 check (interest >= 0),
  late_fee       numeric(14, 2) not null default 0 check (late_fee >= 0),
  note           text check (note is null or length(note) <= 2000),
  created_by     uuid not null,
  created_at     timestamptz not null default now(),
  constraint gst_challans_gstin_state check (left(gstin, 2) = state_code),
  constraint gst_challans_not_empty check (tax_igst + tax_cgst + tax_sgst + interest + late_fee > 0)
);

create index if not exists gst_challans_period_idx on gst_challans (state_code, period_year, period_month);

comment on table gst_challans is
  'PMT-06 challans (CPIN, CIN, deposit date, amounts per head) against a TCS return period — migration 105.';

alter table gst_filings enable row level security;
alter table gst_challans enable row level security;
revoke all on gst_filings from anon, authenticated;
revoke all on gst_challans from anon, authenticated;

-- The period lock ---------------------------------------------------------
--
-- gstr8_drafts is keyed by (operator GSTIN, FY "2026-27", month name
-- "October"), as the portal's utility writes it; gst_filings by (state, year,
-- month number). This maps one onto the other. January–March sit in the FY's
-- second calendar year.
create or replace function gstr8_period_locked(p_gstin text, p_fy text, p_month text)
returns boolean
language sql
stable
set search_path = public
as $function$
  select coalesce(p_fy ~ '^[0-9]{4}-[0-9]{2}$', false)
     and exists (
       select 1
         from gst_filings f
        where f.return_type = 'GSTR-8'
          and f.locked_at is not null
          and f.state_code = left(upper(coalesce(p_gstin, '')), 2)
          and f.period_month = array_position(
                array['January','February','March','April','May','June','July',
                      'August','September','October','November','December'], p_month)
          and f.period_year = split_part(p_fy, '-', 1)::int
                              + case when p_month in ('January', 'February', 'March') then 1 else 0 end
     );
$function$;

create or replace function gstr8_drafts_refuse_locked()
returns trigger
language plpgsql
set search_path = public
as $function$
declare
  r gstr8_drafts%rowtype;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  if gstr8_period_locked(r.gstin, r.fy, r.month)
     -- An UPDATE that moves a draft OUT of a locked period is still a change
     -- to the locked period's draft.
     or (tg_op = 'UPDATE' and gstr8_period_locked(old.gstin, old.fy, old.month)) then
    raise exception 'period_locked: GSTR-8 for % % (%) has been filed and is locked', r.month, r.fy, r.gstin
      using errcode = 'check_violation',
            hint = 'Unlock the period on /admin/gst/filings, with a reason, before changing its draft.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$function$;

drop trigger if exists gstr8_drafts_period_lock on gstr8_drafts;
create trigger gstr8_drafts_period_lock
  before insert or update or delete on gstr8_drafts
  for each row execute function gstr8_drafts_refuse_locked();

commit;
