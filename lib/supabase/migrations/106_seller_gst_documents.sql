-- 106: a seller's GST documents — invoice numbers, frozen HSN, credit notes,
-- e-way bill numbers.
--
-- Tweekart issues the tax invoice (or bill of supply) for each seller's part of
-- an order, on the seller's behalf. Until now that document carried the ORDER
-- number — random, and shared by every seller in the order — and an HSN code
-- read from the listing as it is today. Rule 46 of the CGST Rules wants each
-- supplier's invoices numbered consecutively, unique within a financial year,
-- and an issued invoice must not change afterwards.
--
-- 1. order_items.hsn_code — frozen on insert, like the GST rate (103). Every
--    later edit of the listing's code (the seller's, or Admin → HSN manager's
--    fixer) used to rewrite past invoices.
-- 2. seller_document_counters + next_seller_document_no() — one running number
--    per seller, per document type, per financial year (April–March, India
--    time): "TK002/2627/1" is TK002's first invoice of FY 2026-27, and
--    "TK002/CN2627/1" its first credit note. At most 16 characters (rule 46(b));
--    longer seller codes drop the slashes. Numbers are taken inside the caller's
--    transaction, so a rolled-back acceptance does not leave a gap.
-- 3. order_consignments.invoice_no / invoice_date — taken when the seller
--    ACCEPTS the parcel (or it moves on any further, e.g. an admin override).
--    Not at checkout: an unpaid checkout that expires would burn a number. Not
--    at dispatch: a parcel worth over ₹50,000 needs an e-way bill, and the
--    e-way bill is made out against the invoice number, so the seller needs
--    the number before they press "Ready to ship". A parcel cancelled after
--    acceptance keeps its number, as a cancelled invoice (GSTR-1 Table 13
--    counts them).
-- 4. order_consignments.eway_bill_no — given by the seller when booking a
--    parcel worth over ₹50,000 (rule 138), sent to Ekart as `ewbn`.
-- 5. credit_notes — one per (return, seller) when the return is refunded,
--    numbered in the seller's credit-note series, citing the parcel's invoice,
--    with its lines FROZEN (return_items is rebuilt whenever refund_amount
--    changes; an issued credit note must not be).
--
-- Backfills: HSN on existing lines from today's listing (the best there is,
-- and what invoices already showed); invoice numbers for parcels already
-- accepted, in date order; credit notes for returns already refunded.
-- Re-running is a no-op.

begin;

-- ---------------------------------------------------------------------------
-- 1. HSN frozen on each order line
-- ---------------------------------------------------------------------------

alter table order_items add column if not exists hsn_code text;
comment on column order_items.hsn_code is
  'The listing''s HSN code when the line was ordered (migration 106). Frozen: invoices and credit notes read this, never the listing.';

create or replace function order_items_hsn()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.hsn_code is null and new.product_id is not null then
    select nullif(btrim(p.hsn_code), '') into new.hsn_code from products p where p.id = new.product_id;
  end if;
  return new;
end;
$$;
-- BEFORE triggers fire in name order: "0" sorts before order_items_a_gst_rate.
drop trigger if exists order_items_0_hsn on order_items;
create trigger order_items_0_hsn
  before insert on order_items
  for each row execute function order_items_hsn();

-- No update trigger on order_items watches hsn_code (they are column-scoped to
-- line_total / seller_id / commission_pct), so this moves no money.
update order_items oi
   set hsn_code = nullif(btrim(p.hsn_code), '')
  from products p
 where p.id = oi.product_id
   and oi.hsn_code is null
   and nullif(btrim(p.hsn_code), '') is not null;

-- ---------------------------------------------------------------------------
-- 2. Running numbers per seller, document type and financial year
-- ---------------------------------------------------------------------------

create table if not exists seller_document_counters (
  seller_id uuid not null,
  doc_type text not null check (doc_type in ('invoice', 'credit_note')),
  fy text not null check (fy ~ '^[0-9]{4}$'),            -- '2627' = FY 2026-27
  last_no integer not null check (last_no > 0),
  primary key (seller_id, doc_type, fy)
);
comment on table seller_document_counters is
  'The last number used in each seller''s invoice / credit-note series, per financial year (migration 106). Only next_seller_document_no() writes it.';
alter table seller_document_counters enable row level security;
revoke all on seller_document_counters from anon, authenticated;

-- '2627' for any date from 1 Apr 2026 to 31 Mar 2027.
create or replace function india_fy_code(p_date date)
returns text
language sql
immutable
as $$
  select case
           when extract(month from p_date) >= 4
             then to_char(p_date, 'YY') || to_char(p_date + interval '1 year', 'YY')
           else to_char(p_date - interval '1 year', 'YY') || to_char(p_date, 'YY')
         end;
$$;

create or replace function next_seller_document_no(p_seller_id uuid, p_doc_type text, p_date date)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_fy   text := india_fy_code(p_date);
  v_n    integer;
  v_code text;
  v_no   text;
begin
  -- The row lock this takes serialises two acceptances by the same seller, so
  -- no number is handed out twice and none is skipped.
  insert into seller_document_counters (seller_id, doc_type, fy, last_no)
  values (p_seller_id, p_doc_type, v_fy, 1)
  on conflict (seller_id, doc_type, fy)
    do update set last_no = seller_document_counters.last_no + 1
  returning last_no into v_n;

  select nullif(btrim(s.seller_code), '') into v_code from sellers s where s.user_id = p_seller_id;
  v_code := coalesce(v_code, 'S' || upper(substr(replace(p_seller_id::text, '-', ''), 1, 5)));

  v_no := v_code || '/' || case when p_doc_type = 'credit_note' then 'CN' else '' end || v_fy || '/' || v_n;
  -- Rule 46(b): at most 16 characters. Unique per seller either way, since the
  -- code is constant within a seller's series.
  if length(v_no) > 16 then v_no := replace(v_no, '/', ''); end if;
  return v_no;
end;
$$;
revoke all on function next_seller_document_no(uuid, text, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3 + 4. Invoice number and e-way bill on each parcel
-- ---------------------------------------------------------------------------

alter table order_consignments
  add column if not exists invoice_no text,
  add column if not exists invoice_date date,
  add column if not exists eway_bill_no text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'order_consignments_eway_bill_no_check') then
    alter table order_consignments add constraint order_consignments_eway_bill_no_check
      check (eway_bill_no is null or eway_bill_no ~ '^[0-9]{12}$');
  end if;
end $$;

create unique index if not exists order_consignments_invoice_no_uniq
  on order_consignments (seller_id, invoice_no) where invoice_no is not null;
create index if not exists order_consignments_invoice_date_idx
  on order_consignments (seller_id, invoice_date) where invoice_date is not null;

comment on column order_consignments.invoice_no is
  'The seller''s tax invoice / bill of supply number for this parcel (migration 106), taken when the parcel is accepted. Never changes.';
comment on column order_consignments.eway_bill_no is
  'E-way bill number the seller gave when booking a parcel worth over ₹50,000 (migration 106).';

create or replace function order_consignments_invoice()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_date date;
begin
  if new.invoice_no is null and new.status in ('confirmed', 'packed', 'shipped', 'delivered') then
    v_date := (now() at time zone 'Asia/Kolkata')::date;
    new.invoice_no := next_seller_document_no(new.seller_id, 'invoice', v_date);
    new.invoice_date := v_date;
  end if;
  return new;
end;
$$;
drop trigger if exists order_consignments_a_invoice on order_consignments;
create trigger order_consignments_a_invoice
  before insert or update of status on order_consignments
  for each row execute function order_consignments_invoice();

-- Parcels accepted before this, numbered in date order. The update sets only
-- the invoice columns, so the status trigger above does not fire for it.
do $$
declare
  r record;
  d date;
begin
  for r in
    select c.order_id, c.seller_id, coalesce(c.shipped_at, o.placed_at, c.created_at) as at
      from order_consignments c
      join orders o on o.id = c.order_id
     where c.invoice_no is null
       and c.status in ('confirmed', 'packed', 'shipped', 'delivered')
     order by coalesce(c.shipped_at, o.placed_at, c.created_at), c.order_id
  loop
    d := (r.at at time zone 'Asia/Kolkata')::date;
    update order_consignments
       set invoice_no = next_seller_document_no(r.seller_id, 'invoice', d),
           invoice_date = d
     where order_id = r.order_id and seller_id = r.seller_id and invoice_no is null;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Credit notes for refunded returns
-- ---------------------------------------------------------------------------

create table if not exists credit_notes (
  id uuid primary key default gen_random_uuid(),
  credit_note_no text not null,
  credit_note_date date not null,
  seller_id uuid not null,
  -- No cascade: a tax document outlives whatever it was about.
  order_id uuid not null references orders(id),
  return_id uuid not null references returns(id),
  invoice_no text,            -- the invoice it adjusts (null only if the parcel never got one)
  invoice_date date,
  amount integer not null check (amount >= 0),            -- whole rupees, GST-inclusive
  -- [{order_item_id, name, hsn_code, qty, amount, gst_rate_pct}] — frozen.
  lines jsonb not null,
  created_at timestamptz not null default now(),
  constraint credit_notes_one_per_seller unique (return_id, seller_id),
  constraint credit_notes_no_uniq unique (seller_id, credit_note_no)
);
create index if not exists credit_notes_seller_date_idx on credit_notes (seller_id, credit_note_date);
create index if not exists credit_notes_order_idx on credit_notes (order_id);
comment on table credit_notes is
  'A seller''s GST credit note for a refunded return (migration 106, CGST Act s.34 / rule 53). One per (return, seller); lines frozen at issue.';
alter table credit_notes enable row level security;
revoke all on credit_notes from anon, authenticated;

create or replace function issue_return_credit_notes(p_return_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ret  returns%rowtype;
  v_date date;
  v_made integer := 0;
  r      record;
  c      record;
begin
  select * into v_ret from returns where id = p_return_id;
  if v_ret.id is null or v_ret.status <> 'refunded' then return 0; end if;
  v_date := (coalesce(v_ret.refunded_at, now()) at time zone 'Asia/Kolkata')::date;

  for r in
    select ri.seller_id, sum(ri.amount)::int as amount
      from return_items ri
     where ri.return_id = p_return_id
     group by ri.seller_id
    having sum(ri.amount) > 0
     order by ri.seller_id
  loop
    -- Checked first, not ON CONFLICT: a conflicting insert would still have
    -- taken a number from the series and left a gap.
    continue when exists (select 1 from credit_notes cn where cn.return_id = p_return_id and cn.seller_id = r.seller_id);

    select oc.invoice_no, oc.invoice_date into c
      from order_consignments oc
     where oc.order_id = v_ret.order_id and oc.seller_id = r.seller_id;

    insert into credit_notes (credit_note_no, credit_note_date, seller_id, order_id, return_id,
                              invoice_no, invoice_date, amount, lines)
    values (
      next_seller_document_no(r.seller_id, 'credit_note', v_date), v_date, r.seller_id, v_ret.order_id, p_return_id,
      c.invoice_no, c.invoice_date, r.amount,
      (select coalesce(jsonb_agg(jsonb_build_object(
                'order_item_id', oi.id, 'name', oi.name, 'hsn_code', oi.hsn_code, 'qty', ri.qty,
                'amount', ri.amount, 'gst_rate_pct', oi.gst_rate_pct,
                'variant_attributes', oi.variant_attributes
              ) order by oi.id), '[]'::jsonb)
         from return_items ri
         join order_items oi on oi.id = ri.order_item_id
        where ri.return_id = p_return_id and ri.seller_id = r.seller_id)
    );
    v_made := v_made + 1;
  end loop;
  return v_made;
end;
$$;
revoke all on function issue_return_credit_notes(uuid) from public, anon, authenticated;

create or replace function returns_issue_credit_notes()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'refunded' and old.status is distinct from 'refunded' then
    perform issue_return_credit_notes(new.id);
  end if;
  return new;
end;
$$;
-- AFTER, and named after returns_fill_items: the credit note reads the
-- return_items that trigger has just rebuilt when refund_amount changed in the
-- same update.
drop trigger if exists returns_zz_credit_notes on returns;
create trigger returns_zz_credit_notes
  after update of status on returns
  for each row execute function returns_issue_credit_notes();

do $$
declare r record;
begin
  for r in select id from returns where status = 'refunded' order by coalesce(refunded_at, created_at), id loop
    perform issue_return_credit_notes(r.id);
  end loop;
end $$;

commit;
