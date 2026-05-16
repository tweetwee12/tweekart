-- Payout + agent-earnings gating (PRD §14.4 and §14.5).
--
-- Adds delivered_at timestamps, the seller payable-amount helper that excludes
-- items still within the return window or under an open return, and the three
-- agent-referral lifecycle helpers (credit-pending, confirm, reverse).
--
-- Idempotent. Run once.

-- ---------------------------------------------------------------------------
-- Schema additions
-- ---------------------------------------------------------------------------

alter table orders     add column if not exists delivered_at timestamptz;
alter table b2b_orders add column if not exists delivered_at timestamptz;

create index if not exists idx_orders_delivered_at on orders (delivered_at)
  where delivered_at is not null;

-- ---------------------------------------------------------------------------
-- seller_payable_amount: sum of net_to_seller for items that are actually
-- payable right now: order delivered, return window elapsed, no open or
-- refunded return. PRD §14.4.
--
-- The return-window constant (7 days) must match RETURN_WINDOW_DAYS in
-- lib/policies.ts.
-- ---------------------------------------------------------------------------

create or replace function seller_payable_amount(
  p_seller_id uuid,
  p_period_start date,
  p_period_end date
) returns int
language sql
stable
as $$
  select coalesce(sum(oi.net_to_seller), 0)::int
    from order_items oi
    join orders o on o.id = oi.order_id
   where oi.seller_id = p_seller_id
     and o.status = 'delivered'
     and o.delivered_at is not null
     and o.delivered_at + interval '7 days' < now()
     and o.placed_at::date >= p_period_start
     and o.placed_at::date <= p_period_end
     -- Exclude anything with a return that isn't conclusively rejected.
     and not exists (
       select 1 from returns r
        where r.order_id = o.id
          and r.status <> 'rejected'
     );
$$;

-- ---------------------------------------------------------------------------
-- Agent-referral lifecycle (PRD §14.5).
--
-- B2B order flow:
--   1) admin verifies the bank-transfer receipt → credit_agent_referral_pending
--      inserts a 'pending earn' ledger entry for the referring agent.
--   2) admin transitions the b2b_order to 'delivered' → confirm_agent_referral
--      flips 'pending' → 'confirmed' so the balance becomes withdrawable.
--   3) if the receipt is rejected later, or the order is cancelled, call
--      reverse_agent_referral to mark the pending entry rejected and (if it
--      was already confirmed) insert an offsetting reversal entry.
-- ---------------------------------------------------------------------------

create or replace function credit_agent_referral_pending(
  p_b2b_order_id uuid
) returns void
language plpgsql
security definer
as $$
declare
  v_buyer uuid;
  v_total int;
  v_agent uuid;
  v_pct numeric(5,2);
  v_amount int;
  v_existing int;
begin
  -- Idempotent: skip if a credit already exists for this order.
  select count(*) into v_existing
    from agent_ledger
   where related_order_id = p_b2b_order_id
     and entry_type = 'earn';
  if v_existing > 0 then return; end if;

  select user_id, total into v_buyer, v_total
    from b2b_orders where id = p_b2b_order_id;
  if v_buyer is null then return; end if;

  select ar.agent_id, a.commission_pct
    into v_agent, v_pct
    from agent_referrals ar
    join agents a on a.user_id = ar.agent_id
   where ar.buyer_id = v_buyer;
  if v_agent is null then return; end if;

  v_amount := floor(v_total * v_pct / 100.0);
  if v_amount <= 0 then return; end if;

  insert into agent_ledger (
    agent_id, entry_type, status, amount, source,
    related_order_id, related_buyer_id, note
  ) values (
    v_agent, 'earn', 'pending', v_amount, 'b2b_order',
    p_b2b_order_id, v_buyer,
    'Pending — releases on delivery'
  );
end;
$$;

create or replace function confirm_agent_referral(
  p_b2b_order_id uuid
) returns void
language plpgsql
security definer
as $$
begin
  update agent_ledger
     set status = 'confirmed', confirmed_at = now()
   where related_order_id = p_b2b_order_id
     and entry_type = 'earn'
     and status = 'pending';
end;
$$;

create or replace function reverse_agent_referral(
  p_b2b_order_id uuid,
  p_note text default 'Order cancelled / payment rejected'
) returns void
language plpgsql
security definer
as $$
declare
  v_entry record;
begin
  for v_entry in
    select id, agent_id, amount, status, related_buyer_id
      from agent_ledger
     where related_order_id = p_b2b_order_id
       and entry_type = 'earn'
       and status in ('pending', 'confirmed')
  loop
    if v_entry.status = 'pending' then
      -- Never credited as withdrawable — just mark rejected.
      update agent_ledger
         set status = 'rejected', note = p_note
       where id = v_entry.id;
    else
      -- Was confirmed → balance must drop by the same amount.
      insert into agent_ledger (
        agent_id, entry_type, status, amount, source,
        related_order_id, related_buyer_id, note, confirmed_at
      ) values (
        v_entry.agent_id, 'reversal', 'confirmed', -v_entry.amount, 'admin_adjustment',
        p_b2b_order_id, v_entry.related_buyer_id, p_note, now()
      );
    end if;
  end loop;
end;
$$;
