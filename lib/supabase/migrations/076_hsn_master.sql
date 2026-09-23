-- 076_hsn_master.sql
--
-- The HSN/SAC master — searchable by the words a seller would actually use,
-- with an admin-set GST rate per code. Backs the HSN picker on every product
-- form and Admin → HSN manager.
--
-- WHY A LOCAL TABLE
-- `lib/hsn-lookup.ts` resolves a description from the government e-way bill
-- API, which needs an EWAYBILL_* login we do not have — so the picker has
-- never shown a description, and it could only ever confirm an exact code the
-- seller already knew. Sellers do not know HSN codes; they know what they sell.
-- The CBIC master is 21,933 HSN + 681 SAC rows, small enough to hold and index
-- here, so search works offline and a description is always available. The live
-- lookup stays as a fallback for a code the master does not carry.
--
-- WHY `keywords` EXISTS
-- The official descriptions are customs language, not retail language. In the
-- master, a laptop is a "PORTABLE AUTOMATIC DATA PROCESSING MACHINE", and
-- searching "keyboard" finds pipe organs before it finds 847160. Description
-- search alone therefore fails on nearly every real query. `keywords` is a
-- curated everyday-language column, folded into the same tsvector at the same
-- weight as the description, so "laptop" or "saree" lands on the right code.
-- The importer seeds it from the CATEGORY names of products already using each
-- code — category names are admin-curated and clean. Product names are not
-- used: "Coconut Glory Wireless Mouse" would teach the index that "coconut"
-- means 8471. Everything beyond the seed is typed by an admin in the manager.
--
-- WHERE THE RATES COME FROM
-- Nowhere automatic. **The CBIC master carries codes and descriptions only —
-- it has no rate column**, and there is no free authoritative rate feed keyed
-- by HSN. So `gst_rate_pct` starts NULL on every row and an admin fills it in.
-- That is deliberate: a GST rate is a legal fact that ends up on an invoice,
-- and deriving one by chapter or by similarity would be inventing tax advice.
-- `gst_rate_for_hsn()` reports WHICH of three places its answer came from so
-- the UI can be equally honest.
--
-- Rates here stay INFORMATIONAL, exactly as `gst_rate_reference` already was:
-- checkout and invoice maths remain on the flat GST_RATE in lib/pricing.ts.
-- This migration changes nothing about what a customer is charged.

create extension if not exists pg_trgm;

create table if not exists hsn_codes (
  code text primary key,
  kind text not null check (kind in ('hsn', 'sac')),
  description text not null,
  -- Everyday-language search terms. Space separated, lower case, curated.
  keywords text,
  -- First two digits: the GST chapter, which is what gst_rate_reference keys on.
  chapter text generated always as (left(code, 2)) stored,
  digits smallint generated always as (length(code)::smallint) stored,
  -- Admin-set. NULL means "nobody has told us", which the UI must render as
  -- unknown — never as 0%.
  gst_rate_pct numeric(5, 2) check (gst_rate_pct is null or (gst_rate_pct >= 0 and gst_rate_pct <= 100)),
  -- e.g. "5% up to Rs 1000, 12% above". Apparel and footwear are value-banded,
  -- so one number cannot always tell the truth.
  rate_note text,
  rate_updated_at timestamptz,
  rate_updated_by uuid,
  -- How many live listings use this code. Maintained by refresh_hsn_usage();
  -- it ranks search hits and tells the manager which codes are worth rating
  -- first (78 codes carry the whole catalogue today, not 22,614).
  usage_count integer not null default 0,
  search tsvector generated always as (
    setweight(to_tsvector('english', coalesce(description, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(keywords, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(code, '')), 'B')
  ) stored,
  created_at timestamptz not null default now()
);

alter table hsn_codes add column if not exists keywords text;
alter table hsn_codes add column if not exists usage_count integer not null default 0;

create index if not exists idx_hsn_codes_search on hsn_codes using gin (search);
-- text_pattern_ops so `code like '8471%'` can use the index; the default
-- collation operator class does not serve prefix matching.
create index if not exists idx_hsn_codes_prefix on hsn_codes (code text_pattern_ops);
create index if not exists idx_hsn_codes_chapter on hsn_codes (chapter, digits);
create index if not exists idx_hsn_codes_rated on hsn_codes (chapter) where gst_rate_pct is not null;
create index if not exists idx_hsn_codes_usage on hsn_codes (usage_count desc) where usage_count > 0;
-- Trigram: full-text search misses partial words ("lapt"), which is most of
-- what a picker sees while someone is still typing.
create index if not exists idx_hsn_codes_desc_trgm on hsn_codes using gin (description gin_trgm_ops);
create index if not exists idx_hsn_codes_kw_trgm on hsn_codes using gin (keywords gin_trgm_ops);

-- ---------------------------------------------------------------------------
-- usage_count, recomputed from the catalogue. Called by the importer and by
-- the admin manager's refresh; cheap enough to run on demand.
-- ---------------------------------------------------------------------------
create or replace function refresh_hsn_usage()
returns integer
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  v_touched integer;
begin
  update hsn_codes set usage_count = 0 where usage_count <> 0;
  with counts as (
    select hsn_code as code, count(*)::int as n
      from products
     where hsn_code is not null and hsn_code <> ''
     group by hsn_code
  )
  update hsn_codes h set usage_count = counts.n
    from counts
   where counts.code = h.code;
  get diagnostics v_touched = row_count;
  return v_touched;
end
$function$;

-- ---------------------------------------------------------------------------
-- PREFIX LOOKUPS MUST USE THE PRIMARY KEY
--
-- Both functions below need "the nearest shorter code that is a prefix of this
-- one". The natural way to write that —
--     join hsn_codes h2 on h2.code = left(h.code, length(h2.code))
-- — cannot use an index, because the left() argument depends on the candidate
-- row. Over 22,614 codes, once per row, that is a quadratic scan: it ran for
-- five minutes without finishing. Generating the prefix LENGTHS instead and
-- joining on equality turns it into at most six primary-key lookups.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- The rate for a code, and where it came from.
--
-- Three places, most specific first:
--   'code'    — a rate set on this exact code.
--   'parent'  — a rate on the nearest less-specific code (8471 covers
--               84713010 unless that has its own). This is how an admin rates
--               a whole heading in one row instead of ninety.
--   'chapter' — gst_rate_reference, the 2-digit table that predates this one.
-- Returns NO ROW when nothing is known, which callers must render as
-- "unknown", never as zero.
-- ---------------------------------------------------------------------------
drop function if exists gst_rate_for_hsn(text);

create or replace function gst_rate_for_hsn(p_code text)
returns table (rate_pct numeric, source text, source_code text, note text)
language sql
stable
set search_path = public, pg_temp
as $function$
  with code as (
    select regexp_replace(coalesce(p_code, ''), '\D', '', 'g') as c
  ),
  -- A union branch carrying its own ORDER BY / LIMIT has to be a CTE —
  -- Postgres cannot parse `... limit 1 union all ...`.
  specific as (
    select h.gst_rate_pct                                          as rate_pct,
           case when h.code = code.c then 'code' else 'parent' end as source,
           h.code                                                  as source_code,
           h.rate_note                                             as note
      from code
      join generate_series(2, greatest(length(code.c), 2)) n on true
      join hsn_codes h on h.code = left(code.c, n)
     where h.gst_rate_pct is not null
       and length(code.c) >= 2
     order by n desc
     limit 1
  ),
  chapter as (
    select r.rate_pct      as rate_pct,
           'chapter'::text as source,
           r.hsn_chapter   as source_code,
           null::text      as note
      from code
      join gst_rate_reference r on r.hsn_chapter = left(code.c, 2)
     where length(code.c) >= 2
     limit 1
  )
  select rate_pct, source, source_code, note from specific
  union all
  select rate_pct, source, source_code, note from chapter
   where not exists (select 1 from specific);
$function$;

-- ---------------------------------------------------------------------------
-- Search for the picker and the manager.
--
-- A query is either digits (a code being typed) or words (what the thing is),
-- and the two need different matching:
--   digits -> prefix match, shortest code first, so 8471 ranks above 84713010.
--   words  -> full text over description + keywords, then a substring pass so
--             a half-typed word still finds something.
-- Ties break towards codes this catalogue already uses and codes an admin has
-- rated: both mean a human has looked at them.
--
-- `parent_description` carries the heading above each row. 14,709 of the
-- 21,933 HSN rows are 8-digit leaves and the master describes a great many of
-- them as just "OTHER" — the meaning lives one level up. "06029090 · OTHER"
-- tells nobody anything; "under: OTHER LIVE PLANTS" does.
--
-- Both laterals hang off the already-limited `ranked` set, so they run at most
-- p_limit times rather than once per code in the table.
-- ---------------------------------------------------------------------------
drop function if exists search_hsn_codes(text, text, integer, boolean);

create or replace function search_hsn_codes(
  p_q text,
  p_kind text default null,          -- 'hsn' | 'sac' | null for both
  p_limit integer default 20,
  p_only_unrated boolean default false
)
returns table (
  code text,
  kind text,
  description text,
  parent_description text,
  keywords text,
  digits smallint,
  usage_count integer,
  gst_rate_pct numeric,
  rate_note text,
  effective_rate_pct numeric,
  rate_source text
)
language plpgsql
stable
set search_path = public, pg_temp
as $function$
declare
  v_q      text := btrim(coalesce(p_q, ''));
  v_digits text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
  v_limit  int  := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_words  boolean := btrim(coalesce(p_q, '')) <> '' and not (btrim(coalesce(p_q, '')) ~ '^[0-9 ]+$');
begin
  return query
  with picked as (
    -- No query: the manager's default listing. Codes in use first, then
    -- headings — a flat dump of 8-digit codes is useless to browse.
    select p.code, p.rank from (
      select h.code, 0::float4 as rank
        from hsn_codes h
       where v_q = ''
         and (p_kind is null or h.kind = p_kind)
         and (not p_only_unrated or h.gst_rate_pct is null)
       order by h.usage_count desc, h.digits asc, h.code asc
       limit v_limit
    ) p
    union all
    -- Digits only: a code is being typed.
    select p.code, p.rank from (
      select h.code, 0::float4 as rank
        from hsn_codes h
       where v_q <> '' and not v_words and v_digits <> ''
         and h.code like v_digits || '%'
         and (p_kind is null or h.kind = p_kind)
         and (not p_only_unrated or h.gst_rate_pct is null)
       order by h.digits asc, h.code asc
       limit v_limit
    ) p
    union all
    -- Words: full text over description + keywords.
    select p.code, p.rank from (
      select h.code, ts_rank_cd(h.search, websearch_to_tsquery('english', v_q)) as rank
        from hsn_codes h
       where v_words
         and h.search @@ websearch_to_tsquery('english', v_q)
         and (p_kind is null or h.kind = p_kind)
         and (not p_only_unrated or h.gst_rate_pct is null)
       order by rank desc, h.usage_count desc, h.digits asc
       limit v_limit
    ) p
    union all
    -- Partial words: "lapt" is not a lexeme, so full text cannot see it.
    select p.code, p.rank from (
      select h.code, -1::float4 as rank
        from hsn_codes h
       where v_words
         and (h.description ilike '%' || v_q || '%' or h.keywords ilike '%' || v_q || '%')
         and not (h.search @@ websearch_to_tsquery('english', v_q))
         and (p_kind is null or h.kind = p_kind)
         and (not p_only_unrated or h.gst_rate_pct is null)
       order by h.usage_count desc, h.digits asc, h.code asc
       limit v_limit
    ) p
  ),
  ranked as (
    select distinct on (picked.code) picked.code, picked.rank
      from picked
     order by picked.code, picked.rank desc
  )
  select h.code, h.kind, h.description, par.description, h.keywords, h.digits, h.usage_count,
         h.gst_rate_pct, h.rate_note, g.rate_pct, g.source
    from ranked
    join hsn_codes h on h.code = ranked.code
    left join lateral gst_rate_for_hsn(h.code) g on true
    left join lateral (
      -- Nearest shorter prefix, by primary-key lookup. See the note above.
      select h2.description
        from generate_series(2, greatest(length(h.code) - 1, 2)) n
        join hsn_codes h2 on h2.code = left(h.code, n)
       where length(h2.code) < length(h.code)
         -- Skip ancestors that are themselves a bare "OTHER" / "OTHER:" —
         -- 06029090 sits under 060290 "OTHER:", which explains nothing, and
         -- under 0602 "OTHER LIVE PLANTS", which explains everything.
         and h2.description !~* '^[[:space:]]*other[[:space:]]*[:.]?[[:space:]]*$'
       order by n desc
       limit 1
    ) par on true
   order by ranked.rank desc,
            h.usage_count desc,
            (h.gst_rate_pct is not null) desc,
            h.digits asc,
            h.code asc
   limit v_limit;
end
$function$;

-- ---------------------------------------------------------------------------
-- Codes the catalogue uses that are not in the master.
--
-- These exist because validateProductDraft only ever checked "4-8 digits", so
-- "12345678" and "00000000" passed. The manager lists them so an admin can see
-- which listings need fixing; nothing here changes the listings.
-- ---------------------------------------------------------------------------
create or replace function hsn_codes_not_in_master()
returns table (code text, listings bigint)
language sql
stable
set search_path = public, pg_temp
as $function$
  select p.hsn_code, count(*)
    from products p
   where p.hsn_code is not null
     and p.hsn_code <> ''
     and not exists (select 1 from hsn_codes h where h.code = p.hsn_code)
   group by p.hsn_code
   order by count(*) desc, p.hsn_code;
$function$;

-- Read-only reference reached only through authenticated /api routes running
-- as the service role (migration 066), so no client-role grants.
revoke all on function gst_rate_for_hsn(text) from public, anon, authenticated;
revoke all on function search_hsn_codes(text, text, integer, boolean) from public, anon, authenticated;
revoke all on function refresh_hsn_usage() from public, anon, authenticated;
revoke all on function hsn_codes_not_in_master() from public, anon, authenticated;
grant execute on function gst_rate_for_hsn(text) to service_role;
grant execute on function search_hsn_codes(text, text, integer, boolean) to service_role;
grant execute on function refresh_hsn_usage() to service_role;
grant execute on function hsn_codes_not_in_master() to service_role;
-- ---------------------------------------------------------------------------
-- Every listing on an HSN code that is not in the master, with the evidence
-- for a replacement. See listInvalidHsnListings() for why the two kinds of
-- evidence are kept apart rather than merged into one "best guess".
-- ---------------------------------------------------------------------------
create or replace function invalid_hsn_listings()
returns table (
  product_id uuid,
  product_name text,
  bad_code text,
  category_name text,
  seller_name text,
  approval_status text,
  visible boolean,
  suggestion text,
  suggestion_description text,
  suggestion_kind text,
  hint_code text,
  hint_description text,
  hint_listings bigint
)
language sql
stable
set search_path = public, pg_temp
as $function$
  select p.id,
         p.name,
         p.hsn_code,
         cat.name,
         s.business_name,
         p.approval_status::text,
         p.visible,
         anc.code,
         anc.description,
         case when anc.code is not null then 'ancestor' end,
         hint.code,
         hint.description,
         hint.n
    from products p
    left join categories cat on cat.id = p.category_id
    left join sellers s on s.user_id = p.seller_id
    -- The typed code, shortened until it is real — but only down to a 6-digit
    -- SUBHEADING, never a 4-digit heading or a 2-digit chapter.
    --
    -- 6 digits means the seller typed a real subheading and got the tail wrong:
    -- 62089100 shortens to 620891 "OF COTTON", which is that nightdress exactly,
    -- and the 8-digit leaf is simply absent from this master extract. Allowing 4
    -- digits made a test listing called "demoo" (code 844563) prefill as 8445
    -- "MACHINES FOR PREPARING TEXTILE FIBRES", and a money plant (060129) as
    -- 0601 "BULBS, TUBERS". Those are coincidences of the leading digits, and
    -- prefilling them would put a confident wrong answer in front of an admin.
    left join lateral (
      select h.code, h.description
        from generate_series(6, greatest(length(p.hsn_code) - 1, 6)) n
        join hsn_codes h on h.code = left(p.hsn_code, n)
       order by n desc
       limit 1
    ) anc on true
    -- What the rest of this category uses. A hint, never a preselection.
    left join lateral (
      select pp.hsn_code as code, count(*) as n, max(h2.description) as description
        from products pp
        join hsn_codes h2 on h2.code = pp.hsn_code
       where pp.category_id = p.category_id
         and pp.id <> p.id
       group by pp.hsn_code
       order by count(*) desc, pp.hsn_code
       limit 1
    ) hint on true
   where p.hsn_code is not null
     and p.hsn_code <> ''
     and not exists (select 1 from hsn_codes h3 where h3.code = p.hsn_code)
   order by (anc.code is null), cat.name nulls last, p.name;
$function$;

revoke all on function invalid_hsn_listings() from public, anon, authenticated;
grant execute on function invalid_hsn_listings() to service_role;
