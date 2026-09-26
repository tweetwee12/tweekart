-- 079_notification_engine.sql
--
-- What the app's lifecycle notifications need beyond order events (see
-- features/notifications/engagement.ts):
--
-- 1. product_watch_events — a queue of "this product got cheaper" and "this
--    product is back in stock", written by a trigger on products, so every
--    path that changes a price or stock (seller edit, master sheet, stock
--    page, admin, restock after a cancel) is covered without hooking each one.
--    The daily engagement cron drains it into wishlist notifications.
--
-- 2. notification_prefs — a customer can turn off reminders (cart, wishlist,
--    review requests) and offers (admin campaigns). Order, payment, return
--    and security messages are transactional and always sent. No row means
--    both are on.
--
-- 3. An index so "has this been sent already?" checks stay cheap — every
--    reminder is sent once per thing it is about.
--
-- Server-only, like every table since 066.

create table if not exists product_watch_events (
  id           bigint generated always as identity primary key,
  product_id   uuid not null references products (id) on delete cascade,
  kind         text not null check (kind in ('price_drop', 'back_in_stock')),
  old_price    numeric,
  new_price    numeric,
  created_at   timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists idx_product_watch_pending on product_watch_events (created_at) where processed_at is null;
alter table product_watch_events enable row level security;
revoke all on product_watch_events from anon, authenticated;

create or replace function queue_product_watch_event() returns trigger
language plpgsql
as $$
begin
  -- Only what a shopper would care about: a live B2C listing.
  if not (new.visible and new.approval_status = 'approved' and new.b2c_available) then
    return new;
  end if;
  if new.price < old.price then
    insert into product_watch_events (product_id, kind, old_price, new_price) values (new.id, 'price_drop', old.price, new.price);
  end if;
  if coalesce(old.stock, 0) <= 0 and new.stock > 0 then
    insert into product_watch_events (product_id, kind, new_price) values (new.id, 'back_in_stock', new.price);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_queue_product_watch_event on products;
create trigger trg_queue_product_watch_event
  after update of price, stock on products
  for each row execute function queue_product_watch_event();

create table if not exists notification_prefs (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  reminders  boolean not null default true,
  offers     boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table notification_prefs enable row level security;
revoke all on notification_prefs from anon, authenticated;

create index if not exists idx_notifications_user_type_entity on notifications (user_id, type, entity_id);
