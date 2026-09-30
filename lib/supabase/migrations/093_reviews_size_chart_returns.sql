-- 093_reviews_size_chart_returns.sql
--
-- Three product-page fixes.
--
-- 1. Rating counters that follow the reviews.
--    products.rating_avg / rating_count / review_count were never updated
--    when a review was written or approved, so product pages said "0 ratings
--    · 0 reviews" above a real review. A trigger now recomputes them from the
--    APPROVED reviews on every insert, update or delete, and the counters are
--    backfilled once. review_count counts reviews with written text;
--    rating_count counts every approved star rating.
--
-- 2. Size chart per listing (the way Meesho does it): the seller enters the
--    garment measurements for each size, in inches or cm, and the product
--    page shows them with an inches/cm switch. jsonb, validated by the app:
--      { "unit": "in" | "cm",
--        "columns": ["Bust", "Waist", "Length"],
--        "rows": [{ "size": "M", "values": [36, 30, 44] }],
--        "note": "optional" }
--
-- 3. Return terms per listing: returnable, replacement only, or not
--    returnable, and the window in days. Existing listings keep today's
--    platform rule (returnable within 7 days). Return shipping is always paid
--    by the seller (platform policy, 2026-10-01), so it is not a per-listing
--    field.

begin;

-- --- 1. rating counters --------------------------------------------------

create or replace function refresh_product_rating(p_product_id uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update products p
     set rating_count = r.n,
         rating_avg   = r.avg,
         review_count = r.written
    from (
      select count(*)::int as n,
             coalesce(round(avg(rating)::numeric, 1), 0) as avg,
             count(*) filter (where nullif(btrim(coalesce(body, '')), '') is not null)::int as written
        from reviews
       where product_id = p_product_id
         and status = 'approved'
    ) r
   where p.id = p_product_id;
$$;

create or replace function reviews_refresh_product_rating()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op in ('INSERT', 'UPDATE') then
    perform refresh_product_rating(new.product_id);
  end if;
  if tg_op in ('UPDATE', 'DELETE') and (tg_op = 'DELETE' or old.product_id is distinct from new.product_id) then
    perform refresh_product_rating(old.product_id);
  end if;
  return null;
end;
$$;

drop trigger if exists trg_reviews_refresh_product_rating on reviews;
create trigger trg_reviews_refresh_product_rating
  after insert or update or delete on reviews
  for each row execute function reviews_refresh_product_rating();

-- Backfill every product (a product with no approved review goes to 0 / 0).
select refresh_product_rating(id) from products;

revoke all on function refresh_product_rating(uuid) from public, anon, authenticated;
revoke all on function reviews_refresh_product_rating() from public, anon, authenticated;

-- --- 2 & 3. listing fields -------------------------------------------------

alter table products
  add column if not exists size_chart jsonb,
  add column if not exists return_policy text not null default 'returnable'
    check (return_policy in ('returnable', 'replacement', 'non_returnable')),
  add column if not exists return_window_days smallint not null default 7
    check (return_window_days between 0 and 30);

comment on column products.size_chart is
  'Seller-entered size chart (093): {unit, columns[], rows[{size, values[]}], note}. Null = none.';
comment on column products.return_policy is
  'returnable | replacement | non_returnable (093). Return shipping is always the seller''s.';
comment on column products.return_window_days is
  'Days after delivery a return/replacement can be raised (093). Ignored when non_returnable.';

commit;
