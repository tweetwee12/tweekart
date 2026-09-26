-- 085_no_fee_gst_buyer_delivery.sql
--
-- The owner's decisions, later on 2026-09-26, reversing two of that day's:
--   * NO GST on the platform charge (category commission). fee_gst_pct → 0.
--   * The BUYER pays delivery again (undoes 084's seller-pays switch).
-- The platform charge itself stays the per-category % set in Admin →
-- Categories.
--
-- Nothing had settled under the 18% rule (no snapshot was posted to the
-- ledger) and no order was placed while seller-pays was on, so the unposted
-- snapshots are recomputed under 0% rather than kept.

begin;

alter table finance_settings alter column fee_gst_pct set default 0;
alter table finance_settings alter column seller_pays_delivery set default false;
update finance_settings set fee_gst_pct = 0, updated_at = now() where id = 1;

select finance_set_seller_pays_delivery(false);

-- Unposted snapshots: same rules, no GST on fees, then recompute.
update order_financial_snapshots
   set rules = jsonb_set(rules, '{fee_gst_pct}', '0'::jsonb)
 where posted_at is null;

do $$
declare c record;
begin
  for c in select order_id, seller_id from order_financial_snapshots where posted_at is null loop
    perform finance_snapshot_parcel(c.order_id, c.seller_id);
  end loop;
end $$;

commit;
