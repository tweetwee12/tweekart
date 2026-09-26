-- 078_notifications.sql
--
-- The in-app notification centre (Flutter app → Account → Notifications).
-- Every push the server sends (lib/push.ts) is also written here, so a
-- customer can see an update they swiped away or missed while offline — FCM
-- alone keeps no history. Rows are written even when the customer has no
-- device registered, so the centre is complete from the first order.
--
-- `category` drives the centre's tabs (orders / offers / payments / account);
-- `deep_link` is the app route to open (a website path, e.g.
-- /account/orders/<id>), the same value the push carries.
--
-- Server-only, like every table since 066.

create table if not exists notifications (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  type         text not null,
  category     text not null default 'orders' check (category in ('orders', 'offers', 'payments', 'account')),
  title        text not null,
  body         text not null,
  image_url    text,
  entity_type  text,
  entity_id    text,
  deep_link    text,
  read_at      timestamptz,
  created_at   timestamptz not null default now()
);

create index if not exists idx_notifications_user_created on notifications (user_id, created_at desc);
create index if not exists idx_notifications_user_unread on notifications (user_id) where read_at is null;

alter table notifications enable row level security;
revoke all on notifications from anon, authenticated;

-- Which app build a device runs, so a push can be held back from builds that
-- cannot handle it, and support can see what a customer has installed.
alter table push_tokens add column if not exists app_version text;
