-- 077_push_tokens.sql
--
-- Firebase Cloud Messaging registration tokens for the Android app, so a
-- customer is told when a parcel is confirmed, shipped, delivered or
-- cancelled (features/notifications/order-push.ts).
--
-- One row per device token. The token is the key, not (user, device): when a
-- different customer signs in on the same phone the app re-registers the same
-- token and the row moves to them, so the previous user stops getting pushes.
-- The app also removes its token on sign-out, and the sender deletes any
-- token FCM reports as no longer registered (app uninstalled, data cleared).
--
-- Server-only, like every table since 066: the API routes write it with the
-- service role; client roles have no access.

create table if not exists push_tokens (
  token        text primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  platform     text not null default 'android' check (platform in ('android')),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists idx_push_tokens_user on push_tokens (user_id);

alter table push_tokens enable row level security;
revoke all on push_tokens from anon, authenticated;
