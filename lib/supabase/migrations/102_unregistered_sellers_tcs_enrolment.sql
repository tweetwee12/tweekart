-- 102_unregistered_sellers_tcs_enrolment.sql
--
-- Sellers with no GSTIN (allowed since 2026-10-05) sell under the special
-- procedure of Notification 37/2023-Central Tax (in force 1 Oct 2023). For
-- them the e-commerce operator:
--   * must NOT collect TCS under section 52 — there is no GSTIN to credit it to;
--   * must only let them supply after the GST portal has allotted an
--     ENROLMENT NUMBER, and report their supplies in GSTR-8 by that number;
--   * must not allow them any inter-State supply (enforced at checkout, in TS).
--
-- Until now order_consignment_stamp_tcs (075) withheld 0.5% from every seller.
-- This migration:
--   1. adds gst_enrolment_id to seller_applications and sellers;
--   2. adds seller_gstin(), the one definition of "this seller's GSTIN" — the
--      live record first, else their approved application, because 061's
--      backfill left sellers.gst_number NULL for sellers who never edited it;
--   3. stamps TCS as zero for a seller with no GSTIN (the taxable value is
--      still recorded: GSTR-8 Table 3.1 reports their supplies, without tax);
--   4. re-stamps those sellers' existing parcels. A parcel whose settlement is
--      not yet posted is recomputed by the 083 trigger, so the TCS simply
--      stops being deducted;
--   5. for parcels ALREADY posted (settlement final), credits the TCS back to
--      the seller's wallet: seller_payable is credited and tcs_payable debited,
--      because the money is the seller's, not a Tweekart expense. One ledger
--      transaction per parcel, idempotency-keyed, so a re-run pays nothing twice.
--
-- "No GSTIN" is judged now, not as it was on the order date. A seller who has
-- since registered keeps their past TCS, reported under the GSTIN they now
-- hold. Verify the treatment with a CA.

-- 1. Enrolment number ---------------------------------------------------------
-- GSTN publishes no format for it (its own GSTR-8 utility only checks that it
-- is not blank), so the check is loose: letters and digits, uppercased.
alter table seller_applications add column if not exists gst_enrolment_id text;
alter table sellers             add column if not exists gst_enrolment_id text;

alter table seller_applications drop constraint if exists seller_applications_gst_enrolment_id_check;
alter table seller_applications add constraint seller_applications_gst_enrolment_id_check
  check (gst_enrolment_id is null or gst_enrolment_id ~ '^[A-Z0-9]{8,25}$');
alter table sellers drop constraint if exists sellers_gst_enrolment_id_check;
alter table sellers add constraint sellers_gst_enrolment_id_check
  check (gst_enrolment_id is null or gst_enrolment_id ~ '^[A-Z0-9]{8,25}$');

comment on column sellers.gst_enrolment_id is
  'GST portal enrolment number of a seller with no GSTIN (Notification 37/2023-CT). Reported in GSTR-8 Table 3.1. Migration 102.';

-- 2. One definition of a seller's GSTIN -------------------------------------
create or replace function seller_gstin(p_seller_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    nullif(upper(trim((select gst_number from sellers where user_id = p_seller_id))), ''),
    nullif(upper(trim((
      select gst_number from seller_applications
       where user_id = p_seller_id and status = 'approved'
       order by reviewed_at desc nulls last
       limit 1
    ))), '')
  );
$$;
revoke all on function seller_gstin(uuid) from public, anon, authenticated;

-- 3. TCS stamp: zero for a seller with no GSTIN -------------------------------
-- Same as 075 otherwise. Keep in sync with GST_RATE in lib/pricing.ts and the
-- rates in lib/tcs.ts.
create or replace function order_consignment_stamp_tcs(p_order_id uuid, p_seller_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_gross      integer;
  v_taxable    numeric(12, 2);
  v_rate       numeric(6, 4);
  v_placed     timestamptz;
begin
  select coalesce(sum(oi.line_total), 0) into v_gross
    from order_items oi
   where oi.order_id = p_order_id and oi.seller_id = p_seller_id;

  select coalesce(o.placed_at, o.created_at) into v_placed from orders o where o.id = p_order_id;

  -- Notification 15/2024: 1% before 10 July 2024, 0.5% from it.
  v_rate := case when coalesce(v_placed, now()) >= timestamptz '2024-07-10 00:00:00+00'
                 then 0.0050 else 0.0100 end;

  -- Notification 37/2023: no TCS on a supplier with no GSTIN (migration 102).
  if seller_gstin(p_seller_id) is null then v_rate := 0; end if;

  -- Prices are GST-inclusive, so the taxable value is extracted from them.
  -- TCS is on the taxable value, never on what the customer paid.
  v_taxable := round(v_gross::numeric / 1.18, 2);

  update order_consignments
     set tcs_taxable_value = v_taxable,
         tcs_rate          = v_rate,
         tcs_amount        = round(v_taxable * v_rate, 2)
   where order_id = p_order_id and seller_id = p_seller_id;
end;
$function$;

-- 4. Re-stamp the parcels of sellers with no GSTIN --------------------------------
-- The 083 trigger on tcs_amount recomputes every unposted settlement; posted
-- ones are final and are handled in step 5.
do $$
declare c record;
begin
  for c in
    select oc.order_id, oc.seller_id
      from order_consignments oc
     where oc.tcs_amount > 0
       and oc.seller_id is not null
       and seller_gstin(oc.seller_id) is null
  loop
    perform order_consignment_stamp_tcs(c.order_id, c.seller_id);
  end loop;
end;
$$;

-- 5. Give back TCS already deducted in posted settlements ------------------------
do $$
declare s record;
begin
  for s in
    select f.order_id, f.seller_id, f.tcs, o.order_no
      from order_financial_snapshots f
      join orders o on o.id = f.order_id
     where f.posted_at is not null
       and f.tcs > 0
       and seller_gstin(f.seller_id) is null
  loop
    perform ledger_post(
      'adjustment',
      'tcs_refund_unregistered:' || s.order_id || ':' || s.seller_id,
      'GST TCS refunded for order ' || coalesce(s.order_no, s.order_id::text)
        || ' — TCS does not apply to sellers without a GSTIN',
      jsonb_build_array(
        jsonb_build_object('account', 'seller_payable', 'amount', -s.tcs, 'seller_id', s.seller_id),
        jsonb_build_object('account', 'tcs_payable',    'amount',  s.tcs)
      ),
      s.order_id, s.seller_id
    );
  end loop;
end;
$$;
