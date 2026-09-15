-- 062_seller_traffic_analytics.sql
-- Seller-attributable traffic, for the seller dashboard.
--
-- analytics_events (migration 025) records a product view as a PATH and
-- nothing else, so there is no way to ask "how many views did THIS seller's
-- listings get" without re-parsing '/products/<slug>' and joining products on
-- every read. That is fine for the admin top-paths list and hopeless as the
-- backing query for a dashboard that slices by day, week, month and year.
--
-- This migration:
--   1. adds 'product_click' as a tracked event type — a click on a product
--      card in a listing, search result or home rail, which is the step BEFORE
--      the product page and the one that tells a seller whether their photo
--      and price are winning the browse;
--   2. denormalises product_id + seller_id onto analytics_events, filled by a
--      trigger on insert and backfilled here for existing rows, so every
--      seller-scoped read is an indexed equality lookup;
--   3. adds the two RPCs the dashboard reads.
--
-- seller_id is a snapshot, deliberately NOT a foreign key with a cascade: if a
-- listing changes hands or is deleted, the traffic it earned still belongs to
-- the period it happened in. Analytics rows are history, not live state.
--
-- Idempotent: re-running converges to the same schema and backfills nothing new.

begin;

-- ---------------------------------------------------------------------------
-- 1) The new event type.
-- ---------------------------------------------------------------------------
alter table analytics_events drop constraint if exists analytics_events_event_type_check;
alter table analytics_events add constraint analytics_events_event_type_check
  check (event_type in ('page_view','product_view','product_click','checkout','order_success'));

-- ---------------------------------------------------------------------------
-- 2) Attribution columns.
-- ---------------------------------------------------------------------------
alter table analytics_events add column if not exists product_id uuid;
alter table analytics_events add column if not exists seller_id  uuid;

-- The slug sits in the third path segment of '/products/<slug>'. Stated once
-- here so the trigger and the backfill below cannot disagree about it.
create or replace function analytics_product_slug(p_path text) returns text
language sql
immutable
as $$
  select case
    when p_path like '/products/%' then nullif(split_part(split_part(p_path, '?', 1), '/', 3), '')
    else null
  end;
$$;

create or replace function analytics_attribute_product() returns trigger
language plpgsql
as $$
declare
  v_slug text;
begin
  -- Only the two product-scoped event types carry a slug; everything else
  -- (page_view, checkout, order_success) leaves both columns null.
  if new.event_type not in ('product_view','product_click') then
    return new;
  end if;
  -- A caller that already resolved the product wins — /api/track knows the id
  -- for a click without paying for a slug lookup.
  if new.product_id is not null and new.seller_id is not null then
    return new;
  end if;
  v_slug := analytics_product_slug(new.path);
  if v_slug is null then
    return new;
  end if;
  select p.id, p.seller_id into new.product_id, new.seller_id
    from products p
   where p.slug = v_slug
   limit 1;
  return new;
end;
$$;

drop trigger if exists trg_analytics_attribute_product on analytics_events;
create trigger trg_analytics_attribute_product
  before insert on analytics_events
  for each row
  execute function analytics_attribute_product();

-- Backfill historical product views. Bounded to rows that have no attribution
-- yet, so re-running is a no-op once it has completed.
update analytics_events e
   set product_id = p.id,
       seller_id  = p.seller_id
  from products p
 where e.product_id is null
   and e.event_type in ('product_view','product_click')
   and p.slug = analytics_product_slug(e.path);

-- The dashboard's only access pattern: one seller, one event type, a date range.
create index if not exists idx_analytics_events_seller
  on analytics_events (seller_id, event_type, created_at desc)
  where seller_id is not null;

-- Per-listing breakdown ("your most viewed products").
create index if not exists idx_analytics_events_product
  on analytics_events (product_id, event_type, created_at desc)
  where product_id is not null;

-- ---------------------------------------------------------------------------
-- 3) Read APIs.
--
-- Counts and series are separate calls because the dashboard needs the counts
-- for TWO windows (the selected range and the one before it, for the deltas)
-- but a series for only one.
-- ---------------------------------------------------------------------------

-- Views and clicks for one seller in one window. Returns a single row, always —
-- a seller with no traffic gets zeros rather than no row, so the caller never
-- has to special-case an empty result.
-- count() already returns bigint, so there is no cast here: `count(*) filter
-- (where x)::bigint` parses the cast onto the FILTER predicate, not the
-- aggregate, which is a type error waiting to happen.
create or replace function seller_traffic_counts(
  p_seller_id uuid,
  p_from timestamptz,
  p_to timestamptz
) returns table(views bigint, clicks bigint, viewers bigint)
language sql
stable
as $$
  select
    count(*) filter (where e.event_type = 'product_view')  as views,
    count(*) filter (where e.event_type = 'product_click') as clicks,
    -- Distinct anonymous sessions that opened a listing: "how many people",
    -- as opposed to how many times. A null session_id (a beacon from a browser
    -- with sessionStorage blocked) falls back to the row id, so it counts as
    -- its own visitor rather than collapsing every such hit into one.
    count(distinct coalesce(e.session_id, e.id::text))
      filter (where e.event_type = 'product_view')         as viewers
  from analytics_events e
 where e.seller_id = p_seller_id
   and e.created_at >= p_from
   and e.created_at < p_to;
$$;

-- Daily (or monthly) buckets for the chart. `p_bucket` is 'day' or 'month';
-- anything else is treated as 'day'. Empty buckets are filled in by
-- generate_series so the chart has no gaps to misread as zero-width.
create or replace function seller_traffic_series(
  p_seller_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_bucket text default 'day'
) returns table(bucket timestamptz, views bigint, clicks bigint)
language sql
stable
as $$
  -- CTE columns are named b/v/c, not bucket/views/clicks: in a SQL-language
  -- function the RETURNS TABLE names are in scope, and a bare reference that
  -- matches one is ambiguous. Short internal names remove the collision.
  with unit as (
    select case when p_bucket = 'month' then interval '1 month' else interval '1 day' end as step,
           case when p_bucket = 'month' then 'month' else 'day' end as trunc_to
  ),
  slots as (
    select generate_series(
             date_trunc((select u.trunc_to from unit u), p_from),
             date_trunc((select u.trunc_to from unit u), p_to - interval '1 microsecond'),
             (select u.step from unit u)
           ) as b
  ),
  hits as (
    select date_trunc((select u.trunc_to from unit u), e.created_at) as b,
           count(*) filter (where e.event_type = 'product_view')  as v,
           count(*) filter (where e.event_type = 'product_click') as c
      from analytics_events e
     where e.seller_id = p_seller_id
       and e.created_at >= p_from
       and e.created_at < p_to
     group by 1
  )
  select s.b,
         coalesce(h.v, 0),
         coalesce(h.c, 0)
    from slots s
    left join hits h on h.b = s.b
   order by s.b;
$$;

-- Most-viewed listings for one seller in a window, for the dashboard table.
create or replace function seller_top_viewed_products(
  p_seller_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_limit int default 5
) returns table(product_id uuid, name text, slug text, views bigint, clicks bigint)
language sql
stable
as $$
  select e.product_id,
         p.name,
         p.slug,
         count(*) filter (where e.event_type = 'product_view'),
         count(*) filter (where e.event_type = 'product_click')
    from analytics_events e
    join products p on p.id = e.product_id
   where e.seller_id = p_seller_id
     and e.created_at >= p_from
     and e.created_at < p_to
     and e.event_type in ('product_view','product_click')
   group by e.product_id, p.name, p.slug
  having count(*) filter (where e.event_type = 'product_view') > 0
   order by count(*) filter (where e.event_type = 'product_view') desc
   limit greatest(p_limit, 1);
$$;

commit;
