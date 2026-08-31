-- 045_fix_category_commission_default.sql
-- Migration 044 assumed categories.commission_pct didn't exist yet and used
-- `add column if not exists ... default 12.00`. It turned out the column was
-- already present in the live DB (added outside the migrations history,
-- `default 0`, not null) — so the `if not exists` was a no-op and every
-- category was actually sitting at 0%. That meant place_order/place_b2b_order
-- (redefined in 044 to charge the category's rate) were charging 0%
-- commission on every sale until this migration ran.
--
-- Fixes the column default going forward, resets every category still at the
-- placeholder 0% to the 12% baseline (matching the old seller-level
-- standard — admin can adjust per category from the dashboard), and
-- recomputes order_items/b2b_order_items commission using the corrected
-- rates.

begin;

alter table categories alter column commission_pct set default 12.00;

update categories set commission_pct = 12.00 where commission_pct = 0;

update order_items oi
   set commission_pct = c.commission_pct,
       commission_amount = round(oi.line_total * c.commission_pct / 100.0)::int,
       net_to_seller = oi.line_total - round(oi.line_total * c.commission_pct / 100.0)::int
  from products p
  join categories c on c.id = p.category_id
 where oi.product_id = p.id;

update b2b_order_items boi
   set commission_pct = c.commission_pct,
       commission_amount = round(boi.line_total * c.commission_pct / 100.0)::int,
       net_to_seller = boi.line_total - round(boi.line_total * c.commission_pct / 100.0)::int
  from products p
  join categories c on c.id = p.category_id
 where boi.product_id = p.id;

commit;
