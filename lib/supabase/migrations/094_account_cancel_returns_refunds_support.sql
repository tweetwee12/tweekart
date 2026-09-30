-- 094_account_cancel_returns_refunds_support.sql
--
-- Customer account: cancellation, returns with evidence, refund tracking and
-- order-linked support.
--
-- 1. STOCK COMES BACK TO THE VARIANT.
--    cancel_pending_order (005) and cancel_expired_orders (001) predate
--    variants (046): they add the quantity back to products.stock. For a
--    listing with variants, products.stock is the SUM of its variants, kept by
--    a trigger, so the size that was reserved never came back — every
--    expired kurti order shrank that size's stock for good. restore_order_stock
--    returns each line to its variant when it has one, to the product
--    otherwise, and both old functions now use it.
--
-- 2. CUSTOMERS CAN CANCEL A PLACED ORDER until a courier is booked for it
--    (status placed/confirmed, no live order_shipments row). The order's
--    status cascades to its parcels as it always has. A paid online order is
--    refunded by the caller (Razorpay is outside the database).
--
-- 3. RETURNS NAME THEIR ITEMS AND CARRY EVIDENCE: a reason code, the order
--    lines being returned (null = the whole order, as before), photo keys in
--    the private bucket, and a UPI ID to refund a cash-on-delivery order to.
--    return_items_fill (075) now splits the refund across the chosen lines
--    only, so a seller whose line was not returned is not held back.
--
-- 4. REFUNDS ARE TRACKED: one row per refund, whatever started it
--    (cancellation, return, late payment, admin), with amount, method,
--    status, Razorpay refund id or bank reference, and dates.
--
-- 5. SUPPORT TICKETS linked to an order: a case number, a thread of messages,
--    a status and a first-response target.
--
-- All new tables are service-role only (066).

begin;

-- --- 1. stock ---------------------------------------------------------------

create or replace function restore_order_stock(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Variant lines: back to the variant; the sync trigger rolls the product up.
  update product_variants pv
     set stock = pv.stock + t.qty
    from (select variant_id, sum(qty)::int as qty
            from order_items
           where order_id = p_order_id and variant_id is not null
           group by variant_id) t
   where pv.id = t.variant_id;

  -- Plain lines: back to the product.
  update products p
     set stock = p.stock + t.qty
    from (select product_id, sum(qty)::int as qty
            from order_items
           where order_id = p_order_id and variant_id is null
           group by product_id) t
   where p.id = t.product_id;
end;
$$;

create or replace function cancel_pending_order(p_order_id uuid, p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status order_status;
  v_payment_status payment_status;
begin
  select status, payment_status into v_status, v_payment_status
    from orders where id = p_order_id and user_id = p_user_id
    for update;
  if not found then return false; end if;
  if v_status <> 'pending_payment' or v_payment_status <> 'pending' then return false; end if;
  perform restore_order_stock(p_order_id);
  update orders set status = 'cancelled', expires_at = null where id = p_order_id;
  return true;
end;
$$;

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
       and expires_at < now()
     for update skip locked
  loop
    perform restore_order_stock(v_order.id);
    update orders set status = 'cancelled' where id = v_order.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- --- 2. customer cancellation ----------------------------------------------

-- Returns 'ok' or why not: not_found | not_cancellable | courier_booked.
create or replace function customer_cancel_order(p_order_id uuid, p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status order_status;
begin
  select status into v_status from orders where id = p_order_id and user_id = p_user_id for update;
  if not found then return 'not_found'; end if;
  if v_status not in ('placed', 'confirmed') then return 'not_cancellable'; end if;
  if exists (select 1 from order_shipments where order_id = p_order_id and status <> 'cancelled') then
    return 'courier_booked';
  end if;
  perform restore_order_stock(p_order_id);
  update orders set status = 'cancelled', expires_at = null where id = p_order_id;
  return 'ok';
end;
$$;

-- --- 3. returns -------------------------------------------------------------

alter table returns
  add column if not exists reason_code text
    check (reason_code is null or reason_code in ('damaged', 'defective', 'wrong_item', 'missing_parts', 'size_fit', 'not_as_described', 'changed_mind', 'other')),
  add column if not exists resolution text
    check (resolution is null or resolution in ('refund', 'replacement')),
  add column if not exists item_ids uuid[],
  add column if not exists photos text[] not null default '{}',
  add column if not exists refund_upi text;

comment on column returns.item_ids is 'order_items being returned (094). Null = the whole order.';
comment on column returns.photos is 'Private-bucket keys of the customer''s evidence photos (094).';

create or replace function return_items_fill(p_return_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_order_id uuid;
  v_refund integer;
  v_items uuid[];
  v_total integer;
begin
  select r.order_id, r.refund_amount, r.item_ids into v_order_id, v_refund, v_items
    from returns r where r.id = p_return_id;
  if v_order_id is null then return; end if;
  select coalesce(sum(oi.line_total), 0) into v_total
    from order_items oi
   where oi.order_id = v_order_id and (v_items is null or oi.id = any(v_items));
  if v_total <= 0 then return; end if;

  insert into return_items (return_id, order_id, order_item_id, seller_id, qty, amount)
  select p_return_id, v_order_id, oi.id, oi.seller_id, oi.qty,
         case
           when v_refund is null then oi.line_total
           else round(v_refund::numeric * oi.line_total::numeric / v_total::numeric)::int
         end
    from order_items oi
   where oi.order_id = v_order_id
     and oi.seller_id is not null
     and (v_items is null or oi.id = any(v_items))
  on conflict (return_id, order_item_id) do nothing;
end;
$function$;

-- --- 4. refunds -------------------------------------------------------------

create table if not exists refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  user_id uuid,
  return_id uuid references returns(id) on delete set null,
  cause text not null check (cause in ('cancellation', 'return', 'late_payment', 'duplicate_payment', 'admin')),
  amount integer not null check (amount >= 0),           -- whole rupees
  method text not null check (method in ('razorpay', 'upi', 'bank')),
  status text not null default 'initiated'
    check (status in ('initiated', 'processed', 'failed', 'awaiting_details')),
  razorpay_payment_id text,
  razorpay_refund_id text,
  reference text,                                          -- UTR for manual transfers
  failure_reason text,
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  expected_by date
);
create index if not exists refunds_order_idx on refunds (order_id, created_at desc);
create unique index if not exists refunds_rzp_refund_uniq on refunds (razorpay_refund_id) where razorpay_refund_id is not null;
alter table refunds enable row level security;
revoke all on refunds from anon, authenticated;

-- --- 5. support tickets -----------------------------------------------------

create sequence if not exists support_case_seq start 1001;

create table if not exists support_tickets (
  id uuid primary key default gen_random_uuid(),
  case_no text not null unique default ('TKT-' || nextval('support_case_seq')::text),
  user_id uuid not null,
  order_id uuid references orders(id) on delete set null,
  topic text not null check (topic in ('delivery', 'damaged', 'return_refund', 'payment', 'cancel', 'product', 'account', 'other')),
  subject text not null,
  status text not null default 'open' check (status in ('open', 'awaiting_customer', 'resolved', 'closed')),
  escalated boolean not null default false,
  first_response_due_at timestamptz not null default now() + interval '24 hours',
  first_responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_tickets_user_idx on support_tickets (user_id, updated_at desc);
create index if not exists support_tickets_status_idx on support_tickets (status, updated_at desc);

create table if not exists support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references support_tickets(id) on delete cascade,
  author_role text not null check (author_role in ('customer', 'support')),
  author_id uuid,
  body text not null check (length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists support_messages_ticket_idx on support_messages (ticket_id, created_at);

alter table support_tickets enable row level security;
alter table support_messages enable row level security;
revoke all on support_tickets, support_messages from anon, authenticated;
revoke all on sequence support_case_seq from anon, authenticated;

revoke all on function restore_order_stock(uuid) from public, anon, authenticated;
revoke all on function customer_cancel_order(uuid, uuid) from public, anon, authenticated;

commit;
