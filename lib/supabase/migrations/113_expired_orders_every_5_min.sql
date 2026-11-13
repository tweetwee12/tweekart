-- 113_expired_orders_every_5_min.sql
--
-- An unpaid order reserves its stock when it is placed (place_order
-- decrements it) and expires after 15 minutes (PENDING_ORDER_TTL_MIN), but
-- cancel_expired_orders() — which cancels it, restores the stock and, since
-- 111, releases its coupon — only ran from the daily Vercel cron (Hobby
-- allows no more). So an abandoned checkout kept its stock out of sale for up
-- to a day, and a low-stock product could read "out of stock" with nobody
-- buying it.
--
-- Now:
--   * pg_cron checks every 5 minutes and, when an order is due, calls the
--     app's /api/cron/cancel-expired-orders through pg_net — the same path as
--     the daily cron, so the customer still gets the "payment expired" push.
--     Authenticated like the push-campaign scheduler (082): the Vault secret
--     push_scheduler_secret, which the route now accepts. The daily Vercel
--     cron stays as a backup.
--   * An order is cancelled 15 minutes AFTER its expiry, not at it: room for
--     a payment already under way when the 15 minutes ran out (mark_order_paid
--     still accepts it until then). Starting a payment renews the expiry
--     (create-order), so only orders nobody is paying for are cancelled.
--     lib/pricing EXPIRY_GRACE_MIN must match the interval below.

begin;

create or replace function cancel_expired_orders() returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count int := 0;
  v_order record;
begin
  for v_order in
    select id from orders
     where status = 'pending_payment'
       and payment_status = 'pending'
       and expires_at is not null
       and expires_at < now() - interval '15 minutes'
     for update skip locked
  loop
    perform restore_order_stock(v_order.id);
    update orders set status = 'cancelled' where id = v_order.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function cancel_expired_orders() from public, anon, authenticated;

-- Whether the scheduler has anything to wake the app for.
create or replace function expired_orders_due() returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from orders
     where status = 'pending_payment'
       and payment_status = 'pending'
       and expires_at is not null
       and expires_at < now() - interval '15 minutes'
  );
$$;
revoke all on function expired_orders_due() from public, anon, authenticated;

commit;

-- The scheduler: every 5 minutes, and only when an order is due.
select cron.unschedule(jobid) from cron.job where jobname = 'cancel-expired-orders';
select cron.schedule(
  'cancel-expired-orders',
  '*/5 * * * *',
  $cron$
    select net.http_post(
      url := 'https://tweekart.com/api/cron/cancel-expired-orders',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'push_scheduler_secret')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 20000
    )
    where public.expired_orders_due();
  $cron$
);
