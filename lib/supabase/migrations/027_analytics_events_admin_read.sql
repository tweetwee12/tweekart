-- 027 — let admins read analytics_events through the normal (RLS-respecting)
-- client.
--
-- analytics_events has RLS enabled but shipped with no policies, so every read
-- via supabaseServer() was denied (0 rows) and the admin Traffic panel showed
-- all zeros. Writes were unaffected — /api/track uses the service role, which
-- bypasses RLS. This adds a SELECT policy so active admins can read it directly;
-- everyone else (anon, non-admin authenticated) still cannot.
--
-- The admin check reads public.user_profiles, which has RLS disabled, so the
-- subquery is safe (no recursion). The analytics_top_paths() RPC is SECURITY
-- INVOKER, so it relies on this same policy when called by an admin.

drop policy if exists analytics_events_admin_select on public.analytics_events;
create policy analytics_events_admin_select
  on public.analytics_events
  for select
  using (
    exists (
      select 1
      from public.user_profiles up
      where up.user_id = auth.uid()
        and up.role = 'admin'
        and up.status = 'active'
    )
  );
