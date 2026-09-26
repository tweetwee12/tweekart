-- 084_seller_pays_delivery.sql
--
-- The owner's decision (2026-09-26): the SELLER pays delivery on every order,
-- deducted from the sale price; the buyer pays no delivery at checkout.
--
-- products.free_delivery already means exactly that everywhere — checkout
-- pricing (features/shipping/pricing.ts: source "seller", the courier rate is
-- charged to the seller's parcel), the product page and app ("Free delivery"),
-- and the settlement (order_consignments.seller_shipping_charge →
-- order_financial_snapshots.shipping, migration 083). So the switch is that
-- flag, for every listing and every new one, with one admin control
-- (finance_settings.seller_pays_delivery) to turn it back.
--
-- Orders already placed keep the delivery terms they were placed under.

begin;

alter table finance_settings add column if not exists seller_pays_delivery boolean not null default true;

-- Sets the rule for every listing, now and for new ones. Returns how many
-- listings changed.
create or replace function finance_set_seller_pays_delivery(p_on boolean)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare n int;
begin
  update finance_settings set seller_pays_delivery = p_on, updated_at = now() where id = 1;
  execute format('alter table products alter column free_delivery set default %L', p_on);
  update products set free_delivery = p_on where free_delivery is distinct from p_on;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function finance_set_seller_pays_delivery(boolean) from public, anon, authenticated;

select finance_set_seller_pays_delivery(true);

commit;
