-- 081_push_attribution.sql
--
-- Push analytics, part 2 (after 080): did a notification lead to an order?
--
-- notification_events  what a customer did in the app after tapping a
--                      notification: product_view, add_to_cart,
--                      checkout_started. The app keeps the tapped
--                      notification's id for 24 hours and tags these events
--                      with it. One row per (notification, event, product), so
--                      a retry or a second visit never counts twice.
-- failure_codes        FCM's error codes for devices it refused, e.g.
--                      messaging/registration-token-not-registered (the app
--                      was uninstalled) — for the failure analysis.
--
-- Orders are attributed server-side, over a window the admin picks
-- (push_attributed_orders):
--   direct    the customer TAPPED a notification, then ordered within the
--             window. The latest tap wins.
--   assisted  no tap, but a notification reached their phone within the
--             window before the order.
-- Gross counts every real order (not unpaid online orders that expired).
-- Net takes out cancelled or rejected orders and refunded returns, so the
-- dashboard never passes gross sales off as earned revenue.

create table if not exists notification_events (
  id              bigserial primary key,
  notification_id uuid not null references notifications (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  event           text not null check (event in ('product_view', 'add_to_cart', 'checkout_started')),
  product_id      uuid,
  created_at      timestamptz not null default now()
);

create unique index if not exists uq_notification_events
  on notification_events (notification_id, event, coalesce(product_id, '00000000-0000-0000-0000-000000000000'::uuid));

alter table notification_events enable row level security;
revoke all on notification_events from anon, authenticated;

alter table notifications add column if not exists failure_codes text[];

create index if not exists idx_notifications_user_opened on notifications (user_id, opened_at) where opened_at is not null;

-- Real orders only: an online order whose payment never completed is not a sale.
create or replace function push_attributed_orders(p_since timestamptz, p_window interval)
returns table (order_id uuid, notification_id uuid, kind text, user_id uuid, ordered_at timestamptz, gross numeric, net numeric)
language sql
stable
security definer
set search_path = public
as $$
  select o.id, a.id, a.kind, o.user_id, o.created_at, o.total,
         case when o.status in ('cancelled', 'rejected') then 0
              else o.total - coalesce((select sum(r.refund_amount) from returns r where r.order_id = o.id and r.refunded_at is not null), 0)
         end
    from orders o
    cross join lateral (
      select x.id, x.kind
        from (
          (select n.id, 'direct'::text as kind, 1 as pri
             from notifications n
            where n.user_id = o.user_id and n.created_at >= p_since
              and n.opened_at is not null and n.opened_at <= o.created_at and n.opened_at > o.created_at - p_window
            order by n.opened_at desc
            limit 1)
          union all
          (select n.id, 'assisted'::text, 2
             from notifications n
            where n.user_id = o.user_id and n.created_at >= p_since
              and n.delivered > 0 and n.created_at <= o.created_at and n.created_at > o.created_at - p_window
            order by n.created_at desc
            limit 1)
        ) x
       order by x.pri
       limit 1
    ) a
   where o.created_at >= p_since
     and o.status <> 'pending_payment'
     and not (o.status = 'cancelled' and o.payment_method <> 'cod' and o.payment_status <> 'paid');
$$;

revoke all on function push_attributed_orders(timestamptz, interval) from public, anon, authenticated;

drop function if exists admin_push_stats(timestamptz);

create or replace function admin_push_stats(p_since timestamptz, p_window_hours int default 24)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with n as (
    select nn.*,
           (nn.created_at at time zone 'Asia/Kolkata')::date as day,
           exists (
             select 1 from orders o
              where o.user_id = nn.user_id and o.created_at < nn.created_at
                and o.status not in ('pending_payment', 'cancelled', 'rejected')
           ) as returning_customer
      from notifications nn
     where nn.created_at >= p_since
  ),
  a as (select * from push_attributed_orders(p_since, make_interval(hours => p_window_hours))),
  per as (
    -- Per notification: its attributed orders and, for review requests, reviews written within 7 days.
    select n.id,
           count(a.order_id) filter (where a.kind = 'direct') as direct_orders,
           count(a.order_id) filter (where a.kind = 'assisted') as assisted_orders,
           coalesce(sum(a.net), 0) as net,
           coalesce(sum(a.net) filter (where a.kind = 'direct'), 0) as direct_net,
           coalesce(sum(a.gross), 0) as gross
      from n left join a on a.notification_id = n.id
     group by n.id
  ),
  nx as (select n.*, per.direct_orders, per.assisted_orders, per.net, per.direct_net, per.gross from n join per using (id))
  select jsonb_build_object(
    'window_hours', p_window_hours,
    'totals', (
      select jsonb_build_object(
        'sent',          count(*),
        'recipients',    count(distinct user_id),
        'tracked',       count(*) filter (where devices is not null),
        'no_device',     count(*) filter (where devices = 0),
        'delivered',     count(*) filter (where delivered > 0),
        'failed_only',   count(*) filter (where devices > 0 and coalesce(delivered, 0) = 0),
        'device_sends',  coalesce(sum(devices), 0),
        'device_failed', coalesce(sum(failed), 0),
        'opened',        count(*) filter (where opened_at is not null),
        'opened_push',   count(*) filter (where opened_via in ('push', 'banner')),
        'opened_centre', count(*) filter (where opened_via = 'centre'),
        'read',          count(*) filter (where read_at is not null),
        'median_open_minutes', round((percentile_cont(0.5) within group (order by extract(epoch from opened_at - created_at) / 60)
                                        filter (where opened_via in ('push', 'banner')))::numeric, 1)
      ) from n
    ),
    'attribution', (
      select jsonb_build_object(
        'direct_orders',   count(*) filter (where kind = 'direct'),
        'assisted_orders', count(*) filter (where kind = 'assisted'),
        'direct_gross',    coalesce(sum(gross) filter (where kind = 'direct'), 0),
        'direct_net',      coalesce(sum(net) filter (where kind = 'direct'), 0),
        'assisted_net',    coalesce(sum(net) filter (where kind = 'assisted'), 0),
        'gross',           coalesce(sum(gross), 0),
        'net',             coalesce(sum(net), 0),
        'lost',            count(*) filter (where net < gross)
      ) from a
    ),
    'funnel', (
      select jsonb_build_object(
        'product_view',     count(distinct notification_id) filter (where event = 'product_view'),
        'add_to_cart',      count(distinct notification_id) filter (where event = 'add_to_cart'),
        'checkout_started', count(distinct notification_id) filter (where event = 'checkout_started')
      ) from notification_events e where e.notification_id in (select id from n)
    ),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object('day', to_char(day, 'YYYY-MM-DD'), 'sent', sent, 'tracked', tracked, 'delivered', delivered, 'opened', opened, 'orders', orders, 'revenue', revenue) order by day), '[]'::jsonb)
        from (
          select day,
                 count(*) as sent,
                 count(*) filter (where devices is not null) as tracked,
                 count(*) filter (where delivered > 0) as delivered,
                 count(*) filter (where opened_at is not null) as opened,
                 sum(direct_orders) as orders,
                 sum(direct_net) as revenue
            from nx group by day
        ) d
    ),
    'by_type', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'type', type, 'category', category, 'sent', sent, 'tracked', tracked, 'delivered', delivered, 'opened', opened,
               'direct_orders', direct_orders, 'assisted_orders', assisted_orders, 'net', net, 'direct_net', direct_net, 'reviews', reviews, 'last_sent', last_sent
             ) order by sent desc), '[]'::jsonb)
        from (
          select type, min(category) as category,
                 count(*) as sent,
                 count(*) filter (where devices is not null) as tracked,
                 count(*) filter (where delivered > 0) as delivered,
                 count(*) filter (where opened_at is not null) as opened,
                 sum(direct_orders) as direct_orders,
                 sum(assisted_orders) as assisted_orders,
                 sum(net) as net,
                 sum(direct_net) as direct_net,
                 case when type = 'review_request' then (
                   select count(distinct r.id) from reviews r join nx r2 on r2.type = 'review_request' and r.user_id = r2.user_id
                    where r.created_at >= r2.created_at and r.created_at < r2.created_at + interval '7 days'
                 ) end as reviews,
                 max(created_at) as last_sent
            from nx group by type
        ) t
    ),
    'campaigns', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', id, 'title', title, 'image_url', image_url, 'route', route, 'sent_at', sent_at,
               'sent', sent, 'tracked', tracked, 'delivered', delivered, 'opened', opened,
               'direct_orders', direct_orders, 'assisted_orders', assisted_orders, 'net', net, 'direct_net', direct_net
             ) order by sent_at desc), '[]'::jsonb)
        from (
          select entity_id as id, min(title) as title, min(image_url) as image_url, min(deep_link) as route,
                 min(created_at) as sent_at,
                 count(*) as sent,
                 count(*) filter (where devices is not null) as tracked,
                 count(*) filter (where delivered > 0) as delivered,
                 count(*) filter (where opened_at is not null) as opened,
                 sum(direct_orders) as direct_orders,
                 sum(assisted_orders) as assisted_orders,
                 sum(net) as net,
                 sum(direct_net) as direct_net
            from nx where entity_type = 'campaign' and entity_id is not null
           group by entity_id
           order by min(created_at) desc
           limit 50
        ) c
    ),
    'heatmap', (
      -- When notifications go out (IST weekday × hour) and how often they are tapped.
      select coalesce(jsonb_agg(jsonb_build_object('dow', dow, 'hour', hour, 'sent', sent, 'opened', opened)), '[]'::jsonb)
        from (
          select extract(isodow from created_at at time zone 'Asia/Kolkata')::int as dow,
                 extract(hour from created_at at time zone 'Asia/Kolkata')::int as hour,
                 count(*) filter (where devices > 0) as sent,
                 count(*) filter (where devices > 0 and opened_at is not null) as opened
            from n group by 1, 2
        ) h
    ),
    'failures', (
      select coalesce(jsonb_agg(jsonb_build_object('code', code, 'count', c) order by c desc), '[]'::jsonb)
        from (select code, count(*) as c from n, unnest(n.failure_codes) as code group by code) f
    ),
    'frequency', (
      -- Notifications per customer in the range, and how engaged each group is (fatigue).
      select coalesce(jsonb_agg(jsonb_build_object('bucket', bucket, 'users', users, 'sent', sent, 'tracked', tracked, 'opened', opened) order by ord), '[]'::jsonb)
        from (
          select case when k = 1 then '1' when k <= 3 then '2–3' when k <= 6 then '4–6' else '7+' end as bucket,
                 min(k) as ord, count(*) as users, sum(k) as sent, sum(t) as tracked, sum(o) as opened
            from (
              select user_id, count(*) as k,
                     count(*) filter (where devices is not null) as t,
                     count(*) filter (where opened_at is not null) as o
                from n group by user_id
            ) u
           group by 1
        ) b
    ),
    'cohorts', (
      select coalesce(jsonb_agg(jsonb_build_object('cohort', cohort, 'users', users, 'sent', sent, 'tracked', tracked, 'opened', opened, 'direct_orders', direct_orders, 'net', net, 'direct_net', direct_net) order by cohort), '[]'::jsonb)
        from (
          select case when returning_customer then 'returning' else 'new' end as cohort,
                 count(distinct user_id) as users,
                 count(*) as sent,
                 count(*) filter (where devices is not null) as tracked,
                 count(*) filter (where opened_at is not null) as opened,
                 sum(direct_orders) as direct_orders,
                 sum(net) as net,
                 sum(direct_net) as direct_net
            from nx group by 1
        ) c
    ),
    'devices', (
      select jsonb_build_object(
        'devices', count(*),
        'users', count(distinct user_id),
        'active_30d', count(*) filter (where last_seen_at >= now() - interval '30 days'),
        'new_in_range', count(*) filter (where created_at >= p_since),
        'platforms', (
          select coalesce(jsonb_agg(jsonb_build_object('platform', platform, 'devices', c) order by c desc), '[]'::jsonb)
            from (select platform, count(*) as c from push_tokens group by 1) pp
        ),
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

revoke all on function admin_push_stats(timestamptz, int) from public, anon, authenticated;

-- One campaign in full (Admin → Push analytics → a campaign).
create or replace function admin_push_campaign(p_id text, p_window_hours int default 24)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with n as (select * from notifications where entity_type = 'campaign' and entity_id = p_id),
  a as (
    select * from push_attributed_orders((select min(created_at) from n), make_interval(hours => p_window_hours))
     where notification_id in (select id from n)
  )
  select case when not exists (select 1 from n) then null else jsonb_build_object(
    'id', p_id,
    'window_hours', p_window_hours,
    'message', (select jsonb_build_object('title', title, 'body', body, 'image_url', image_url, 'route', deep_link, 'sent_at', created_at) from n order by created_at limit 1),
    'totals', (
      select jsonb_build_object(
        'sent', count(*),
        'tracked', count(*) filter (where devices is not null),
        'no_device', count(*) filter (where devices = 0),
        'delivered', count(*) filter (where delivered > 0),
        'failed_only', count(*) filter (where devices > 0 and coalesce(delivered, 0) = 0),
        'opened', count(*) filter (where opened_at is not null),
        'opened_push', count(*) filter (where opened_via in ('push', 'banner')),
        'opened_centre', count(*) filter (where opened_via = 'centre'),
        'median_open_minutes', round((percentile_cont(0.5) within group (order by extract(epoch from opened_at - created_at) / 60)
                                        filter (where opened_via in ('push', 'banner')))::numeric, 1)
      ) from n
    ),
    'funnel', (
      select jsonb_build_object(
        'product_view',     count(distinct notification_id) filter (where event = 'product_view'),
        'add_to_cart',      count(distinct notification_id) filter (where event = 'add_to_cart'),
        'checkout_started', count(distinct notification_id) filter (where event = 'checkout_started')
      ) from notification_events where notification_id in (select id from n)
    ),
    'attribution', (
      select jsonb_build_object(
        'direct_orders',   count(*) filter (where kind = 'direct'),
        'assisted_orders', count(*) filter (where kind = 'assisted'),
        'direct_gross',    coalesce(sum(gross) filter (where kind = 'direct'), 0),
        'direct_net',      coalesce(sum(net) filter (where kind = 'direct'), 0),
        'assisted_net',    coalesce(sum(net) filter (where kind = 'assisted'), 0),
        'lost',            count(*) filter (where net < gross)
      ) from a
    ),
    'opens_by_hour', (
      -- Taps per hour after sending, first 48 hours: how fast the campaign landed.
      select coalesce(jsonb_agg(jsonb_build_object('hour', h, 'opened', c) order by h), '[]'::jsonb)
        from (
          select floor(extract(epoch from n.opened_at - m.t0) / 3600)::int as h, count(*) as c
            from n, (select min(created_at) as t0 from n) m
           where n.opened_at is not null and n.opened_at < m.t0 + interval '48 hours'
           group by 1
        ) x
    ),
    'failures', (
      select coalesce(jsonb_agg(jsonb_build_object('code', code, 'count', c) order by c desc), '[]'::jsonb)
        from (select code, count(*) as c from n, unnest(n.failure_codes) as code group by code) f
    )
  ) end;
$$;

revoke all on function admin_push_campaign(text, int) from public, anon, authenticated;
