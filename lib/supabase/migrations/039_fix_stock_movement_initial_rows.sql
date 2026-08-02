-- Fix product_stock_movement(): for a product whose only ledger row (the
-- 'initial' anchor seeded in migration 038) falls INSIDE the requested
-- period rather than before it, the movement sum only counted 'add' and
-- 'sale' rows — 'initial' contributed to neither, so Opening(0) + Added(0)
-- - Sales(0) != Closing(10). The reconciliation the sheet is built around
-- (Opening + Added - Sales = Closing) broke for every product whose anchor
-- lands in-period, which is every product created after this month's start.
--
-- Fix: 'initial' rows inside the period count as Added, same as a real
-- restock — the product's stock existing as of some timestamp within the
-- window is indistinguishable from stock being added at that timestamp for
-- reporting purposes.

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
      sum(case when sl.change_type in ('add', 'initial') then sl.qty_delta else 0 end)::int as added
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
