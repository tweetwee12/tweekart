-- 082_push_campaigns.sql
--
-- Scheduled sends and A/B tests for App push campaigns (Admin → App push).
--
-- push_campaigns holds one row per campaign, whether it is sent now or later:
--   variants     [{key:"A", title, body, route, image_url}, {key:"B", ...}]
--   ab_mode      none   — everyone gets A
--                split  — everyone gets A or B, half and half
--                winner — test_percent of the audience gets A or B now;
--                         winner_after_hours later the variant with the higher
--                         open rate goes to everyone else
--   phase        'initial', then 'winner' while a winner send is pending
--   status       scheduled → sending → sent, or → testing (waiting for the
--                winner send) → sending → sent; cancelled; failed
--
-- Every campaign push is written to notifications with entity_id = the
-- campaign id and the variant it got (new column). A customer is never sent
-- the same campaign twice (lib/push.ts `once`), so a retried or resumed run
-- picks up where it stopped.
--
-- A pg_cron job checks every minute and, only when something is due, calls
-- https://tweekart.com/api/cron/push-campaigns (pg_net) with the bearer
-- secret kept in Vault as push_scheduler_secret — the same value as
-- PUSH_SCHEDULER_SECRET in Vercel. Vercel's own crons run once a day on this
-- plan, too coarse for scheduled sends. The secret is created by
-- _dbtools/apply-082.mjs, never written here.

create table if not exists push_campaigns (
  id                 uuid primary key default gen_random_uuid(),
  status             text not null default 'scheduled'
                       check (status in ('scheduled', 'sending', 'testing', 'sent', 'cancelled', 'failed')),
  phase              text not null default 'initial' check (phase in ('initial', 'winner')),
  audience           text not null default 'all' check (audience in ('all', 'test')),
  variants           jsonb not null,
  ab_mode            text not null default 'none' check (ab_mode in ('none', 'split', 'winner')),
  test_percent       int check (test_percent between 5 and 50),
  winner_after_hours int check (winner_after_hours between 1 and 72),
  winner_variant     text,
  send_at            timestamptz not null,
  winner_send_at     timestamptz,
  created_by         uuid not null references auth.users (id),
  created_at         timestamptz not null default now(),
  started_at         timestamptz,
  finished_at        timestamptz,
  attempts           int not null default 0,
  sent_count         int not null default 0,
  last_error         text
);

create index if not exists idx_push_campaigns_due on push_campaigns (status, send_at);
create index if not exists idx_push_campaigns_winner_due on push_campaigns (status, winner_send_at);

alter table push_campaigns enable row level security;
revoke all on push_campaigns from anon, authenticated;

alter table notifications add column if not exists variant text;

-- One campaign in full, now with its plan and each variant's results.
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
  ),
  pc as (select * from push_campaigns where id::text = p_id)
  select case when not exists (select 1 from n) and not exists (select 1 from pc) then null else jsonb_build_object(
    'id', p_id,
    'window_hours', p_window_hours,
    'plan', (select jsonb_build_object(
               'status', status, 'phase', phase, 'audience', audience, 'ab_mode', ab_mode, 'test_percent', test_percent,
               'winner_after_hours', winner_after_hours, 'winner_variant', winner_variant, 'send_at', send_at,
               'winner_send_at', winner_send_at, 'variants', variants, 'sent_count', sent_count, 'last_error', last_error
             ) from pc),
    'message', coalesce(
      (select jsonb_build_object('title', title, 'body', body, 'image_url', image_url, 'route', deep_link, 'sent_at', created_at) from n order by created_at limit 1),
      (select jsonb_build_object('title', variants->0->>'title', 'body', variants->0->>'body', 'image_url', variants->0->>'image_url', 'route', variants->0->>'route', 'sent_at', send_at) from pc)
    ),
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
    'variants', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'variant', v, 'title', title, 'body', body, 'image_url', image_url,
               'sent', sent, 'tracked', tracked, 'delivered', delivered, 'opened', opened,
               'direct_orders', direct_orders, 'net', net
             ) order by v), '[]'::jsonb)
        from (
          -- One row per notification × attributed order, hence the distinct counts.
          select coalesce(n.variant, 'A') as v, min(n.title) as title, min(n.body) as body, min(n.image_url) as image_url,
                 count(distinct n.id) as sent,
                 count(distinct n.id) filter (where n.devices is not null) as tracked,
                 count(distinct n.id) filter (where n.delivered > 0) as delivered,
                 count(distinct n.id) filter (where n.opened_at is not null) as opened,
                 count(a.order_id) filter (where a.kind = 'direct') as direct_orders,
                 coalesce(sum(a.net), 0) as net
            from n left join a on a.notification_id = n.id
           group by 1
        ) vv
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

-- Open rate per variant so far, for picking the winner (delivered as the base:
-- a variant cannot be judged on phones it never reached).
create or replace function push_campaign_variant_rates(p_id text)
returns table (variant text, delivered bigint, opened bigint)
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(variant, 'A'), count(*) filter (where delivered > 0), count(*) filter (where opened_at is not null)
    from notifications
   where entity_type = 'campaign' and entity_id = p_id
   group by coalesce(variant, 'A');
$$;

revoke all on function push_campaign_variant_rates(text) from public, anon, authenticated;

-- The scheduler: every minute, and only when a send is due, wake the app.
create extension if not exists pg_net;
create extension if not exists pg_cron;

create or replace function push_campaigns_due() returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from push_campaigns
     where (status = 'scheduled' and send_at <= now())
        or (status = 'testing' and winner_send_at <= now())
        -- A run that died mid-send (function timeout) is resumed; `once`
        -- skips everyone who already got it.
        or (status = 'sending' and started_at < now() - interval '10 minutes' and attempts < 3)
  );
$$;

revoke all on function push_campaigns_due() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'push-campaigns';
select cron.schedule(
  'push-campaigns',
  '* * * * *',
  $cron$
    select net.http_post(
      url := 'https://tweekart.com/api/cron/push-campaigns',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'push_scheduler_secret')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 10000
    )
    where public.push_campaigns_due();
  $cron$
);
