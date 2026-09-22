-- 074_gstr8_suppliers.sql
-- The utility's two Suppliers Master sheets, as data rather than a dropdown.
--
-- The workbook keeps two lists the filer maintains by hand: Suppliers
-- Master-RD (GSTINs of registered suppliers) and Suppliers Master-UNRD
-- (enrolment numbers of unregistered ones, added in release 7.0). Both feed the
-- "Enable suppliers' Master drop down" pickers on the data sheets.
--
-- The panel's first version had Master-RD as an invisible autocomplete sourced
-- from `sellers`, and no Master-UNRD at all. That was wrong twice over: the
-- filer could not see or edit the list, and Table 3.1 is keyed on an ENROLMENT
-- NUMBER, which nothing in this platform records — there is no table, no
-- column, no source. Those have to be kept somewhere, so they are kept here.
--
-- One table, not two: the sheets differ only in what the identifier is called.
-- `kind` says which sheet a row belongs to, and the unique constraint spans it
-- so the same string may legitimately appear as both (it never will, but the
-- constraint should say what it means).
--
-- Registered suppliers can be pulled in from `sellers` with one button rather
-- than typed — see importSellers() — but the list stays editable afterwards,
-- because a filer may need a GSTIN for a supplier this platform has never
-- heard of, exactly as the workbook allows.
--
-- Service-role only, like every table since 066.

begin;

create table if not exists gstr8_suppliers (
  id uuid primary key default gen_random_uuid(),
  -- 'rd'   -> Suppliers Master-RD, identifier is a 15-character GSTIN
  -- 'unrd' -> Suppliers Master-UNRD, identifier is an enrolment number
  kind text not null check (kind in ('rd', 'unrd')),
  identifier text not null,
  name text not null default '',
  -- True when the row came from a seller record rather than being typed, so
  -- the sheet can say where a line came from and re-importing can refresh it
  -- without touching anything a person added by hand.
  from_sellers boolean not null default false,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint gstr8_suppliers_unique unique (kind, identifier)
);

comment on table gstr8_suppliers is
  'The GSTR-8 utility''s Suppliers Master-RD and -UNRD lists (migration 074). Enrolment numbers in particular exist nowhere else in this database.';

create index if not exists gstr8_suppliers_kind_idx on gstr8_suppliers (kind, name);

alter table gstr8_suppliers enable row level security;
revoke all on gstr8_suppliers from anon, authenticated;

commit;
