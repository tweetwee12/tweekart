-- 092_personalized_home_feed.sql
--
-- The homepage product grid, ordered for each shopper (features/recommendations).
--
-- 1. user_profiles.personalized_recommendations — the account-level switch.
--    On by default; off means the grid falls back to the admin's CMS order and
--    none of the customer's history is read for ranking. The device-level
--    switch (localStorage) covers visitors who are not signed in.
--
-- 2. recommendation_popularity(since) — per live product, views and units sold
--    since a date: the "popular" half of what a new visitor sees, and a small
--    tie-breaker for everyone. Aggregates only; no user ids leave the function.
--
-- Service role only, like everything since 066.

alter table user_profiles
  add column if not exists personalized_recommendations boolean not null default true;

comment on column user_profiles.personalized_recommendations is
  'Homepage recommendations use this customer''s activity (092). False = CMS order, history not read.';

create or replace function recommendation_popularity(p_since timestamptz)
returns table (product_id uuid, views bigint, units bigint)
language sql
stable
as $$
  with v as (
    select e.product_id, count(*) as views
      from analytics_events e
     where e.event_type = 'product_view'
       and e.product_id is not null
       and e.created_at >= p_since
     group by e.product_id
  ),
  s as (
    select i.product_id, sum(i.qty)::bigint as units
      from order_items i
      join orders o on o.id = i.order_id
     where i.product_id is not null
       and o.placed_at >= p_since
       and o.status not in ('pending_payment', 'cancelled')
     group by i.product_id
  )
  select coalesce(v.product_id, s.product_id) as product_id,
         coalesce(v.views, 0)                 as views,
         coalesce(s.units, 0)                 as units
    from v
    full join s on s.product_id = v.product_id;
$$;

revoke all on function recommendation_popularity(timestamptz) from public, anon, authenticated;
