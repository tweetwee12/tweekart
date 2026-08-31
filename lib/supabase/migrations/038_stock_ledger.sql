-- Real stock movement tracking for the Product master sheet's Opening/Sales/
-- Add/Closing columns. products.stock has only ever held the current level —
-- no history of how it got there.
--
-- Deliberately implemented as a trigger on products.stock, NOT by adding
-- ledger-insert code inside place_order/place_buy_now_order/place_b2b_order.
-- Those checkout RPCs were just redefined in migration 037
-- (commission_tracking) and are actively being iterated on — re-touching
-- their bodies here risks clobbering that work or a bad merge of two
-- "create or replace function place_order" migrations. A trigger is
-- transaction-safe, requires zero changes to any existing function, and
-- transparently catches every current AND future code path that changes
-- products.stock (checkout, seller restock, admin edit) without needing to
-- know about them individually.
--
-- Sign convention: qty_delta is negative for a decrease (inferred 'sale'),
-- positive for an increase (inferred 'add'). This can't distinguish "sold"
-- from "seller corrected a bad stock count downward" — in practice stock
-- only decreases via checkout, so the inference holds — but it's a heuristic,
-- not a hard guarantee, since nothing besides the sign is inspected.

create table if not exists stock_ledger (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  qty_delta integer not null,
  balance_after integer not null,
  change_type text not null check (change_type in ('sale', 'add', 'initial')),
  created_at timestamptz not null default now()
);

create index if not exists idx_stock_ledger_product on stock_ledger (product_id, created_at desc);

-- One-time anchor per existing product at its current stock, so period
-- queries have a known opening balance to work from. Idempotent: only
-- inserts for products with no ledger row yet.
insert into stock_ledger (product_id, qty_delta, balance_after, change_type, created_at)
select p.id, p.stock, p.stock, 'initial', p.created_at
from products p
where not exists (select 1 from stock_ledger sl where sl.product_id = p.id);

create or replace function log_stock_change() returns trigger
language plpgsql
as $$
begin
  if new.stock is distinct from old.stock then
    insert into stock_ledger (product_id, qty_delta, balance_after, change_type)
    values (
      new.id,
      new.stock - old.stock,
      new.stock,
      case when new.stock < old.stock then 'sale' else 'add' end
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_log_stock_change on products;
create trigger trg_log_stock_change
  after update of stock on products
  for each row
  execute function log_stock_change();

-- Per-product Opening/Sales/Added/Closing for an arbitrary [p_from, p_to]
-- window, over every product (not just ones with ledger activity in range).
-- Read-only reporting function for the master sheet — not on the checkout
-- path, safe to add independently of the place_order/place_b2b_order work.
create or replace function product_stock_movement(p_from timestamptz, p_to timestamptz)
returns table (
  product_id uuid,
  opening_stock integer,
  sales integer,
  added integer,
  closing_stock integer
)
language sql
stable
as $$
  with opening as (
    select distinct on (sl.product_id) sl.product_id, sl.balance_after as opening_stock
    from stock_ledger sl
    where sl.created_at < p_from
    order by sl.product_id, sl.created_at desc
  ),
  closing as (
    select distinct on (sl.product_id) sl.product_id, sl.balance_after as closing_stock
    from stock_ledger sl
    where sl.created_at <= p_to
    order by sl.product_id, sl.created_at desc
  ),
  movement as (
    select
      sl.product_id,
      sum(case when sl.change_type = 'sale' then -sl.qty_delta else 0 end)::int as sales,
      sum(case when sl.change_type = 'add' then sl.qty_delta else 0 end)::int as added
    from stock_ledger sl
    where sl.created_at >= p_from and sl.created_at <= p_to
    group by sl.product_id
  )
  select
    p.id as product_id,
    coalesce(o.opening_stock, 0) as opening_stock,
    coalesce(m.sales, 0) as sales,
    coalesce(m.added, 0) as added,
    coalesce(c.closing_stock, p.stock) as closing_stock
  from products p
  left join opening o on o.product_id = p.id
  left join closing c on c.product_id = p.id
  left join movement m on m.product_id = p.id;
$$;
