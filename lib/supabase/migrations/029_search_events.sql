-- 029: search-term log powering "trending keywords" in the storefront search.
-- Writes and reads go through the service-role key in API routes, so RLS is
-- enabled with no anon policies (service role bypasses it), matching
-- analytics_events.

create table if not exists search_events (
  id          bigint generated always as identity primary key,
  term        text not null,
  session_id  text,                       -- anonymous per-tab id, not PII
  created_at  timestamptz not null default now()
);

create index if not exists idx_search_events_created
  on search_events (created_at desc);
create index if not exists idx_search_events_term_lower
  on search_events (lower(term));

alter table search_events enable row level security;

-- Top search terms since a cutoff, grouped case-insensitively. Returns a
-- representative original casing (min) plus the hit count.
create or replace function trending_search_terms(days int default 30, lim int default 8)
returns table(term text, hits bigint)
language sql
stable
as $$
  select min(term) as term, count(*)::bigint as hits
  from search_events
  where created_at > now() - make_interval(days => days)
  group by lower(term)
  order by hits desc, term asc
  limit lim;
$$;
