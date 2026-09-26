-- 080_push_analytics.sql
--
-- Push analytics (Admin → Push analytics). Each notifications row (078) now
-- also records what happened to it:
--
--   devices    how many of the customer's devices FCM was asked to reach
--              (0 = the customer has no app installed; null = sent before 080)
--   delivered  how many of those FCM accepted. FCM does not report whether
--   failed     the phone displayed it, so this is "handed to Google", not
--              "seen" — opens are the honest engagement number.
--   opened_at  first tap: on the tray notification or in-app banner
--   opened_via ('push' / 'banner'), or on the row in the notification centre
--              ('centre'). "Mark all read" sets read_at only, never opened_at.
--
-- admin_push_stats() does the counting in one round trip. Server-only, like
-- every table and function since 066.

alter table notifications
  add column if not exists devices    int,
  add column if not exists delivered  int,
  add column if not exists failed     int,
  add column if not exists opened_at  timestamptz,
  add column if not exists opened_via text check (opened_via in ('push', 'banner', 'centre'));

create index if not exists idx_notifications_created on notifications (created_at desc);
create index if not exists idx_notifications_campaign on notifications (entity_id, created_at) where entity_type = 'campaign';

create or replace function admin_push_stats(p_since timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with n as (
    select *, (created_at at time zone 'Asia/Kolkata')::date as day
      from notifications
     where created_at >= p_since
  )
  select jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'sent',        count(*),
        'recipients',  count(distinct user_id),
        'tracked',     count(*) filter (where devices is not null),
        'no_device',   count(*) filter (where devices = 0),
        'delivered',   count(*) filter (where delivered > 0),
        'failed_only', count(*) filter (where devices > 0 and coalesce(delivered, 0) = 0),
        'opened',      count(*) filter (where opened_at is not null),
        'opened_push', count(*) filter (where opened_via in ('push', 'banner')),
        'opened_centre', count(*) filter (where opened_via = 'centre'),
        'read',        count(*) filter (where read_at is not null)
      ) from n
    ),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object('day', to_char(day, 'YYYY-MM-DD'), 'sent', sent, 'tracked', tracked, 'delivered', delivered, 'opened', opened) order by day), '[]'::jsonb)
        from (
          select day,
                 count(*) as sent,
                 count(*) filter (where devices is not null) as tracked,
                 count(*) filter (where delivered > 0) as delivered,
                 count(*) filter (where opened_at is not null) as opened
            from n group by day
        ) d
    ),
    'by_type', (
      select coalesce(jsonb_agg(jsonb_build_object('type', type, 'category', category, 'sent', sent, 'tracked', tracked, 'delivered', delivered, 'opened', opened, 'last_sent', last_sent) order by sent desc), '[]'::jsonb)
        from (
          select type, min(category) as category,
                 count(*) as sent,
                 count(*) filter (where devices is not null) as tracked,
                 count(*) filter (where delivered > 0) as delivered,
                 count(*) filter (where opened_at is not null) as opened,
                 max(created_at) as last_sent
            from n group by type
        ) t
    ),
    'campaigns', (
      select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'image_url', image_url, 'route', route, 'sent_at', sent_at, 'sent', sent, 'tracked', tracked, 'delivered', delivered, 'opened', opened) order by sent_at desc), '[]'::jsonb)
        from (
          select entity_id as id, min(title) as title, min(image_url) as image_url, min(deep_link) as route,
                 min(created_at) as sent_at,
                 count(*) as sent,
                 count(*) filter (where devices is not null) as tracked,
                 count(*) filter (where delivered > 0) as delivered,
                 count(*) filter (where opened_at is not null) as opened
            from n where entity_type = 'campaign' and entity_id is not null
           group by entity_id
           order by min(created_at) desc
           limit 25
        ) c
    ),
    'devices', (
      select jsonb_build_object(
        'devices', count(*),
        'users', count(distinct user_id),
        'active_30d', count(*) filter (where last_seen_at >= now() - interval '30 days'),
        'new_in_range', count(*) filter (where created_at >= p_since),
        'versions', (
          select coalesce(jsonb_agg(jsonb_build_object('version', v, 'devices', c) order by c desc), '[]'::jsonb)
            from (select coalesce(app_version, 'unknown') as v, count(*) as c from push_tokens group by 1) vv
        )
      ) from push_tokens
    ),
    'prefs', (
      select jsonb_build_object(
        'offers_off', count(*) filter (where offers = false),
        'reminders_off', count(*) filter (where reminders = false)
      ) from notification_prefs
    )
  );
$$;

revoke all on function admin_push_stats(timestamptz) from public, anon, authenticated;
