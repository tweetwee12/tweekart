-- Customer self-service: pending-payment cancellation.
--
-- Adds: cancel_pending_order RPC. Lets a customer cancel their own
-- pending_payment order (e.g. closed the payment popup, changed mind). Stock
-- is restored atomically, and expires_at is cleared so the expiry cron skips it.
--
-- Returns are handled in TypeScript (single insert with checks) — no RPC needed.
--
-- Idempotent. Run once.

create or replace function cancel_pending_order(
  p_order_id uuid,
  p_user_id uuid
) returns boolean
language plpgsql
security definer
as $$
declare
  v_status order_status;
  v_payment_status payment_status;
begin
  -- Lock the order row so we can't race with the expiry cron or the webhook.
  select status, payment_status into v_status, v_payment_status
    from orders
   where id = p_order_id and user_id = p_user_id
   for update;
  if not found then return false; end if;

  -- Only the buyer's own un-paid, un-fulfilled orders can be cancelled here.
  if v_status <> 'pending_payment' or v_payment_status <> 'pending' then
    return false;
  end if;

  -- Restore reserved stock.
  update products p
     set stock = p.stock + oi.qty
    from order_items oi
   where oi.order_id = p_order_id and p.id = oi.product_id;

  update orders
     set status = 'cancelled',
         expires_at = null
   where id = p_order_id;

  return true;
end;
$$;
