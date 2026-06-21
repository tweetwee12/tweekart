-- First-party traffic analytics.
--
-- Adds: analytics_events — one row per tracked client event (page view,
-- product view, checkout visit, order-success visit). Written by the public
-- /api/track endpoint via the service role; read only in admin server code.
--
-- No RLS: this codebase disables RLS app-wide (see schema.sql) and isolates
-- access via server-only code. These rows are never read from the browser.
--
-- Also adds analytics_top_paths(): grouped top-path counts for the admin
-- "Traffic" page (e.g. most-viewed product pages in a window).
--
-- Idempotent. Run once.

create table if not exists analytics_events (
  id          bigint generated always as identity primary key,
  event_type  text not null
                check (event_type in ('page_view','product_view','checkout','order_success')),
  path        text not null,
  session_id  text,                       -- anonymous per-tab id, not PII
  user_id     uuid,                       -- set when the visitor is signed in
  referrer    text,
  created_at  timestamptz not null default now()
);

create index if not exists idx_analytics_events_created
  on analytics_events (created_at desc);

create index if not exists idx_analytics_events_type_created
  on analytics_events (event_type, created_at desc);

-- Top paths for an event type since a cutoff (used for "most viewed products").
create or replace function analytics_top_paths(
  p_event_type text,
  p_since timestamptz,
  p_limit int default 10
) returns table(path text, views bigint)
language sql
stable
as $$
  select path, count(*)::bigint as views
    from analytics_events
   where event_type = p_event_type
     and created_at >= p_since
   group by path
   order by views desc
   limit greatest(p_limit, 1);
$$;
