-- 107: freeze who issued each GST document, and who bought on B2B.
--
-- 106 numbers each seller's invoices and credit notes and freezes their lines,
-- but the SUPPLIER block (name, address, GSTIN, composition, enrolment number)
-- was still read live from `sellers` whenever a document was opened. A seller
-- who later renamed, moved or registered for GST would re-render every invoice
-- they had already issued with the new details — and a bill of supply would
-- turn into a tax invoice. An issued document must not change (rule 46/49).
--
-- 1. seller_supplier_snapshot() — the supplier block as it is right now, by
--    the same rules as getSellerIdentities() in features/orders/documents.ts.
-- 2. order_consignments.supplier — frozen when the invoice number is taken
--    (106's trigger, replaced here to stamp it too).
-- 3. credit_notes.supplier — copied from the invoice it adjusts: a credit note
--    is issued by the same registered person who issued the invoice (s.34).
-- 4. b2b_orders.buyer_gstin — the business buyer's GSTIN, frozen when the
--    order is placed, printed on the B2B tax invoice so the buyer can claim
--    input tax credit (rule 46(e)).
--
-- Backfills: the supplier block on every parcel 106 already numbered and on
-- every credit note, from the seller as they are today (the best there is —
-- and what those documents show today anyway); buyer GSTIN on existing B2B
-- orders from today's profile. Moves no money: no trigger watches these
-- columns. Re-running is a no-op.

begin;

-- ---------------------------------------------------------------------------
-- 1. The supplier block, now
-- ---------------------------------------------------------------------------

-- GSTIN by seller_gstin() (102); composition from the GST register cache
-- (101); address from the approved application, else the pickup address;
-- enrolment number only when there is no GSTIN. The state code is derived
-- when rendering: the GSTIN's first two digits, else pickup_state.
create or replace function seller_supplier_snapshot(p_seller_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with s as (
    select business_name, gst_enrolment_id, pickup_line1, pickup_city, pickup_state, pickup_pincode
      from sellers
     where user_id = p_seller_id
  ),
  a as (
    select pickup_address as p
      from seller_applications
     where user_id = p_seller_id and status = 'approved'
     order by reviewed_at desc nulls last
     limit 1
  ),
  g as (select seller_gstin(p_seller_id) as gstin)
  select jsonb_build_object(
    'name', (select business_name from s),
    'address', coalesce(
      (select nullif(concat_ws(', ',
                nullif(btrim(p->>'line1'), ''), nullif(btrim(p->>'city'), ''), nullif(btrim(p->>'district'), ''),
                nullif(concat_ws(' ', nullif(btrim(p->>'state'), ''), nullif(btrim(p->>'pincode'), '')), '')), '')
         from a),
      (select nullif(concat_ws(', ',
                nullif(btrim(pickup_line1), ''), nullif(btrim(pickup_city), ''),
                nullif(concat_ws(' ', nullif(btrim(pickup_state), ''), nullif(btrim(pickup_pincode), '')), '')), '')
         from s)
    ),
    'gstin', (select gstin from g),
    'composition', coalesce((
      select exists (select 1 from gstin_lookups gl where gl.gstin = g.gstin and gl.taxpayer_type ~* 'composition')
        from g where g.gstin is not null
    ), false),
    'enrolment_id', case when (select gstin from g) is null
                         then (select nullif(btrim(gst_enrolment_id), '') from s) end,
    'pickup_state', (select nullif(btrim(pickup_state), '') from s)
  );
$$;
revoke all on function seller_supplier_snapshot(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Frozen on each parcel with its invoice number
-- ---------------------------------------------------------------------------

alter table order_consignments add column if not exists supplier jsonb;
comment on column order_consignments.supplier is
  'The supplier block printed on this parcel''s invoice — name, address, gstin, composition, enrolment_id, pickup_state — frozen with invoice_no (migration 107). Never changes.';

-- 106's trigger, now also stamping the supplier.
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
    new.supplier := seller_supplier_snapshot(new.seller_id);
  end if;
  return new;
end;
$$;

-- No status change, so neither 106's trigger nor the status triggers fire.
update order_consignments
   set supplier = seller_supplier_snapshot(seller_id)
 where invoice_no is not null
   and supplier is null;

-- ---------------------------------------------------------------------------
-- 3. Copied onto each credit note from its invoice
-- ---------------------------------------------------------------------------

alter table credit_notes add column if not exists supplier jsonb;
comment on column credit_notes.supplier is
  'The supplier block of the invoice this note adjusts (order_consignments.supplier), frozen at issue (migration 107).';

-- 106's function, now also copying the supplier block.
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

    select oc.invoice_no, oc.invoice_date, oc.supplier into c
      from order_consignments oc
     where oc.order_id = v_ret.order_id and oc.seller_id = r.seller_id;

    insert into credit_notes (credit_note_no, credit_note_date, seller_id, order_id, return_id,
                              invoice_no, invoice_date, supplier, amount, lines)
    values (
      next_seller_document_no(r.seller_id, 'credit_note', v_date), v_date, r.seller_id, v_ret.order_id, p_return_id,
      c.invoice_no, c.invoice_date, coalesce(c.supplier, seller_supplier_snapshot(r.seller_id)), r.amount,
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

update credit_notes cn
   set supplier = coalesce(
         (select oc.supplier from order_consignments oc where oc.order_id = cn.order_id and oc.seller_id = cn.seller_id),
         seller_supplier_snapshot(cn.seller_id))
 where cn.supplier is null;

-- ---------------------------------------------------------------------------
-- 4. The business buyer's GSTIN on each B2B order
-- ---------------------------------------------------------------------------

alter table b2b_orders add column if not exists buyer_gstin text;
comment on column b2b_orders.buyer_gstin is
  'The buyer''s GSTIN (user_profiles.gst_number) when the order was placed (migration 107). Frozen: the B2B tax invoice prints this, never the profile.';

create or replace function b2b_orders_buyer_gstin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.buyer_gstin is null then
    select nullif(upper(btrim(up.gst_number)), '') into new.buyer_gstin
      from user_profiles up where up.user_id = new.user_id;
  end if;
  return new;
end;
$$;
revoke all on function b2b_orders_buyer_gstin() from public, anon, authenticated;
drop trigger if exists b2b_orders_0_buyer_gstin on b2b_orders;
create trigger b2b_orders_0_buyer_gstin
  before insert on b2b_orders
  for each row execute function b2b_orders_buyer_gstin();

update b2b_orders bo
   set buyer_gstin = nullif(upper(btrim(up.gst_number)), '')
  from user_profiles up
 where up.user_id = bo.user_id
   and bo.buyer_gstin is null
   and nullif(btrim(up.gst_number), '') is not null;

commit;
