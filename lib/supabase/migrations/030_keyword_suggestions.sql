-- 030: prefix keyword completions for the storefront search typeahead.
-- Powers the "keyword suggestion" rows (Amazon/Flipkart-style) at the top of
-- the search dropdown. Reads search_events (RLS-locked to service role, like
-- trending_search_terms in 029) and returns the most-searched terms that start
-- with what the user has typed. Called via the service-role key from the
-- suggest endpoint, which is edge-cached, so this never sees per-user data.

create or replace function keyword_suggestions(prefix text, lim int default 6)
returns table(term text, hits bigint)
language sql
stable
as $$
  select min(term) as term, count(*)::bigint as hits
  from search_events
  where char_length(term) >= 2
    and lower(term) like lower(prefix) || '%'
    and lower(term) <> lower(prefix)          -- don't echo the exact query back
  group by lower(term)
  order by hits desc, term asc
  limit lim;
$$;
