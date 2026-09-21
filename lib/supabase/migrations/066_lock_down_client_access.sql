-- Lock the client roles out of the database.
--
-- PREREQUISITE: the app must already be running the code where
-- supabaseServer() sends data calls through the service role
-- (lib/supabase/server.ts). Applied before that deploy, this migration takes
-- the live site down: every server query would still run as anon/authenticated
-- and be refused.
--
-- Why. Until now 39 of 44 tables had row level security off, `anon` and
-- `authenticated` held every privilege on every table, and every function was
-- executable by anyone. This app authorises in code (require<Role>() guards,
-- see migrations 025/040), but Supabase's REST API is public and the browser
-- holds the same anon key and session token the server used. So anyone could:
--   - read every seller's PAN, GSTIN, phone and pickup address;
--   - UPDATE user_profiles and make themselves admin;
--   - call mark_order_paid() and mark their own order paid without paying;
--   - call place_order()/cancel_pending_order() on another user's account, or
--     credit an agent's ledger.
-- The guards only mean something if the database refuses everyone but the
-- server. After this migration only service_role has table and function
-- access, except the read-only storefront catalogue below.
--
-- Rollback (emergency only, it reopens all of the above):
--   lib/supabase/rollbacks/066_lock_down_client_access.sql

-- 1. Row level security on every table. With no policy, a client role sees
--    and changes nothing even if a grant slips back in later.
do $$
declare
  t regclass;
begin
  for t in
    select c.oid::regclass
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind in ('r', 'p')
       and not c.relrowsecurity
  loop
    execute format('alter table %s enable row level security', t);
  end loop;
end $$;

-- 2. No table or sequence privileges for client roles.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- 3. No function calls by client roles; the server calls them as service_role.
--    Trigger functions are left alone: they cannot be called over the API, and
--    firing a trigger does not check EXECUTE.
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prokind in ('f', 'p')
       and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- 4. verify_b2b_bank_transfer() updates a `payments` table that does not
--    exist, and nothing calls it. It could only ever fail; drop it.
drop function if exists verify_b2b_bank_transfer(uuid);

-- 5. SECURITY DEFINER functions run as their owner, so they must not resolve
--    names through a search_path the caller controls. Every one of them only
--    uses objects in public (pg_catalog is always searched first).
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prosecdef
       and not coalesce(array_to_string(p.proconfig, ',') ~ 'search_path', false)
  loop
    execute format('alter function %s set search_path = public, pg_temp', f);
  end loop;
end $$;

-- 6. The one thing the anonymous client still reads: the public catalogue,
--    for the statically cached storefront (supabasePublic(), no session).
--    Read-only, live rows only, and categories without the platform's
--    commission rates.
grant select on products, brands, cms_sections to anon;
grant select (id, slug, name, icon, image_url, parent_id, position, category_tag) on categories to anon;

drop policy if exists storefront_read on products;
create policy storefront_read on products
  for select to anon
  using (visible and approval_status = 'approved');

drop policy if exists storefront_read on brands;
create policy storefront_read on brands
  for select to anon
  using (true);

drop policy if exists storefront_read on categories;
create policy storefront_read on categories
  for select to anon
  using (true);

drop policy if exists storefront_read on cms_sections;
create policy storefront_read on cms_sections
  for select to anon
  using (active);

-- 7. Admins read analytics_events through the server (service role) now. This
--    policy was written for the user-scoped client and grants nothing without
--    a table privilege; dropped so it does not suggest otherwise.
drop policy if exists analytics_events_admin_select on analytics_events;

-- 8. Objects created from here on start closed as well. (Tables also get RLS
--    switched on automatically by the rls_auto_enable event trigger.)
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated;
alter default privileges for role postgres in schema public
  grant execute on functions to service_role;
