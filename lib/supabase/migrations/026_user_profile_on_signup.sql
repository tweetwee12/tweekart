-- 026 — auto-create a user_profiles row for every new auth user.
--
-- Problem: signups (Google OAuth, email/password, email OTP) create a row in
-- auth.users but nothing was creating the matching public.user_profiles row.
-- The admin Users list reads from user_profiles, so those accounts were
-- invisible to admins. This adds the standard Supabase signup trigger and
-- backfills any existing auth users that are missing a profile.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_profiles (user_id, role, status)
  values (new.id, 'customer', 'active')
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill: every auth user without a profile gets a default customer profile.
insert into public.user_profiles (user_id, role, status)
select u.id, 'customer', 'active'
from auth.users u
left join public.user_profiles p on p.user_id = u.id
where p.user_id is null
on conflict (user_id) do nothing;
