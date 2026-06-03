-- Effective B2C offer per catalog product = the cheapest offer that is
-- approved + visible + in stock. Ties broken by created_at asc (stable).
-- Returns one row per catalog product that currently has a live offer.
-- Idempotent (CREATE OR REPLACE).

create or replace function catalog_effective_offers()
returns table (
  catalog_product_id uuid,
  offer_id uuid,
  seller_id uuid,
  price int,
  mrp int,
  seller_count int
)
language sql
stable
as $$
  select distinct on (o.catalog_product_id)
         o.catalog_product_id,
         o.id   as offer_id,
         o.seller_id,
         o.price,
         o.mrp,
         (select count(*) from offers o2
            where o2.catalog_product_id = o.catalog_product_id
              and o2.approval_status = 'approved' and o2.visible = true and o2.stock > 0
         )::int as seller_count
    from offers o
   where o.approval_status = 'approved' and o.visible = true and o.stock > 0
   order by o.catalog_product_id, o.price asc, o.created_at asc;
$$;
