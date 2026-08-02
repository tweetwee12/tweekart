-- Composite Product Code for the Product master sheet: Seller Code +
-- Category Tag + a per-(seller, category) sequence, e.g. 'TK001-GPU-001'.
-- Assigned going forward at product-creation time (see
-- generateProductCode() in features/admin/reference-data.ts); this
-- migration backfills existing products whose seller has a seller_code
-- (migration 036) AND whose category has a category_tag (migration 036) —
-- both are required, so products under an untagged category are left null
-- until that category gets a tag.

alter table products add column if not exists product_code text unique;

do $$
declare
  pair record;
  prod record;
  n int;
begin
  for pair in
    select distinct s.seller_code, c.category_tag
    from products p
    join sellers s on s.user_id = p.seller_id
    join categories c on c.id = p.category_id
    where p.product_code is null
      and s.seller_code is not null
      and c.category_tag is not null
  loop
    n := 0;
    for prod in
      select p.id
      from products p
      join sellers s on s.user_id = p.seller_id
      join categories c on c.id = p.category_id
      where p.product_code is null
        and s.seller_code = pair.seller_code
        and c.category_tag = pair.category_tag
      order by p.created_at asc
    loop
      n := n + 1;
      update products
         set product_code = pair.seller_code || '-' || pair.category_tag || '-' || lpad(n::text, 3, '0')
       where id = prod.id;
    end loop;
  end loop;
end $$;
