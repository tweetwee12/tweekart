-- 083_finance_ledger.sql
--
-- The seller financial system: one calculation, frozen per order, posted to a
-- double-entry ledger, paid out against it.
--
-- DECISIONS (the owner, 2026-09-26)
--   * Commission is charged on the GST-EXCLUSIVE value of a line (it was on
--     the GST-inclusive price). Orders placed before this migration keep the
--     basis they were placed under.
--   * 18% GST is charged on Tweekart's commission and platform fees and
--     deducted from the settlement; sellers with a GSTIN claim it back.
--   * Income-tax TDS under section 194-O: 0.1% of the taxable value, 5% when
--     the seller has no PAN (206AA). Withheld from the settlement.
--   * No platform fee yet; platform_fee_rules is here, empty, for when there is.
--   * Shipping is unchanged (067): the customer pays the courier rate; the
--     seller pays only for a listing marked free delivery.
--   Rates live in finance_settings, not in code. Verify them with a CA before
--   relying on them — tax law moves.
--
-- THE CALCULATION — finance_breakdown()
--   gross        what the customer paid for the seller's lines (GST-inclusive)
--   taxable      gross ÷ (1 + product GST)          product_gst = gross − taxable
--   commission   Σ line base × category commission %, base = taxable or gross
--   platform_fee Σ matching per-item rules × qty + per-parcel rules
--   gst_on_fees  (commission + platform_fee) × fee GST %
--   shipping     what the seller pays for delivery (free-delivery listings)
--   tcs          GST TCS, as already stamped on the parcel (075)
--   tds          taxable × TDS %
--   settlement   gross − every deduction above
-- The product form's earnings calculator (finance_estimate) and every real
-- order (finance_snapshot_parcel) run this same function, so an estimate and
-- the settlement that follows cannot disagree on method — only on inputs
-- (the real price, the real delivery charge).
--
-- SNAPSHOTS — order_financial_snapshots, one per seller parcel. Computed when
-- the lines land and refreshed while inputs settle (delivery charge, TCS).
-- The rules used are stored with it and reused on every refresh, so changing
-- a rate later never rewrites an order. Once posted to the ledger a snapshot
-- is final.
--
-- THE LEDGER — ledger_transactions + ledger_entries, double entry. Every
-- transaction must balance (checked at commit) and no entry can be changed or
-- deleted; a mistake is fixed by a new, reversing transaction. A seller's
-- available balance IS their seller_payable balance — there is no balance
-- column to edit.
--
-- WHEN MONEY MOVES
--   sale        posted once a parcel is delivered, the return window (hold)
--               has passed and no return is open — finance_post_eligible(),
--               run every 15 minutes by pg_cron. Until then it is "pending"
--               (not delivered) or "on hold" (in the return window).
--   payout      finance_mark_payout_paid(): debits the seller's balance and
--               credits the bank, keyed on the payout id (never twice).
--   adjustment  finance_adjust(): an admin credit or debit with a reason the
--               seller can read.
--
-- Server-only, like every table and function since 066.

begin;

-- ---------------------------------------------------------------------------
-- 1. Rules
-- ---------------------------------------------------------------------------

create table if not exists finance_settings (
  id                   int primary key default 1 check (id = 1),
  product_gst_pct      numeric(5, 2) not null default 18 check (product_gst_pct >= 0 and product_gst_pct <= 40),
  commission_basis     text not null default 'exclusive' check (commission_basis in ('exclusive', 'inclusive')),
  fee_gst_pct          numeric(5, 2) not null default 18 check (fee_gst_pct >= 0 and fee_gst_pct <= 40),
  tds_pct              numeric(6, 3) not null default 0.1 check (tds_pct >= 0 and tds_pct <= 10),
  tds_no_pan_pct       numeric(6, 3) not null default 5 check (tds_no_pan_pct >= 0 and tds_no_pan_pct <= 20),
  tcs_pct              numeric(6, 3) not null default 0.5 check (tcs_pct >= 0 and tcs_pct <= 5),
  settlement_hold_days int not null default 7 check (settlement_hold_days between 0 and 60),
  min_payout           int not null default 100 check (min_payout >= 1),
  updated_at           timestamptz not null default now(),
  updated_by           uuid
);
insert into finance_settings (id) values (1) on conflict (id) do nothing;

create table if not exists platform_fee_rules (
  id             uuid primary key default gen_random_uuid(),
  label          text not null,
  category_id    uuid references categories (id) on delete cascade,  -- null = every category
  basis          text not null check (basis in ('per_item', 'per_parcel')),
  amount         numeric(10, 2) not null check (amount >= 0),
  active         boolean not null default true,
  effective_from timestamptz not null default now(),
  effective_to   timestamptz,
  created_by     uuid,
  created_at     timestamptz not null default now()
);

alter table finance_settings enable row level security;
alter table platform_fee_rules enable row level security;
revoke all on finance_settings, platform_fee_rules from anon, authenticated;

-- The rules in force at a moment, as one value a snapshot can keep.
create or replace function finance_rules(p_at timestamptz default now())
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'product_gst_pct', s.product_gst_pct,
    'commission_basis', s.commission_basis,
    'fee_gst_pct', s.fee_gst_pct,
    'tds_pct', s.tds_pct,
    'tds_no_pan_pct', s.tds_no_pan_pct,
    'tcs_pct', s.tcs_pct,
    'fees', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'label', r.label, 'category_id', r.category_id, 'basis', r.basis, 'amount', r.amount))
        from platform_fee_rules r
       where r.active and r.effective_from <= p_at and (r.effective_to is null or r.effective_to > p_at)
    ), '[]'::jsonb)
  )
  from finance_settings s where s.id = 1;
$$;

-- ---------------------------------------------------------------------------
-- 2. The calculation
-- ---------------------------------------------------------------------------

-- p_lines: [{gross, qty, commission_pct, category_id}], gross GST-inclusive.
-- p_tcs: the parcel's stamped TCS, or null to compute it from the rules.
create or replace function finance_breakdown(p_lines jsonb, p_shipping numeric, p_tcs numeric, p_has_pan boolean, p_rules jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  g        numeric := 1 + (p_rules->>'product_gst_pct')::numeric / 100;
  l        jsonb;
  f        jsonb;
  v_lines  jsonb := '[]'::jsonb;
  v_gross  numeric := 0;
  v_tax    numeric := 0;
  v_comm   numeric := 0;
  v_fee    numeric := 0;
  lg       numeric;
  lt       numeric;
  lc       numeric;
  lf       numeric;
  v_gstfee numeric;
  v_ship   numeric := round(coalesce(p_shipping, 0), 2);
  v_tcs    numeric;
  v_tdspct numeric := case when p_has_pan then (p_rules->>'tds_pct')::numeric else (p_rules->>'tds_no_pan_pct')::numeric end;
  v_tds    numeric;
begin
  for l in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    lg := round((l->>'gross')::numeric, 2);
    lt := round(lg / g, 2);
    lc := round(case when p_rules->>'commission_basis' = 'inclusive' then lg else lt end
                * coalesce((l->>'commission_pct')::numeric, 0) / 100, 2);
    lf := 0;
    for f in select * from jsonb_array_elements(coalesce(p_rules->'fees', '[]'::jsonb)) loop
      if f->>'basis' = 'per_item' and (f->>'category_id' is null or f->>'category_id' = l->>'category_id') then
        lf := lf + (f->>'amount')::numeric * coalesce((l->>'qty')::int, 1);
      end if;
    end loop;
    v_gross := v_gross + lg;
    v_tax := v_tax + lt;
    v_comm := v_comm + lc;
    v_fee := v_fee + lf;
    v_lines := v_lines || jsonb_build_object(
      'gross', lg, 'taxable', lt, 'qty', coalesce((l->>'qty')::int, 1),
      'commission_pct', coalesce((l->>'commission_pct')::numeric, 0), 'commission', lc, 'platform_fee', lf,
      'category_id', l->>'category_id', 'name', l->>'name'
    );
  end loop;

  -- Per-parcel fees: once each, when any line is in the rule's category (or it has none).
  for f in select * from jsonb_array_elements(coalesce(p_rules->'fees', '[]'::jsonb)) loop
    if f->>'basis' = 'per_parcel' and jsonb_array_length(v_lines) > 0
       and (f->>'category_id' is null or exists (select 1 from jsonb_array_elements(v_lines) x where x->>'category_id' = f->>'category_id')) then
      v_fee := v_fee + (f->>'amount')::numeric;
    end if;
  end loop;

  v_gstfee := round((v_comm + v_fee) * (p_rules->>'fee_gst_pct')::numeric / 100, 2);
  v_tcs := round(coalesce(p_tcs, v_tax * (p_rules->>'tcs_pct')::numeric / 100), 2);
  v_tds := round(v_tax * v_tdspct / 100, 2);

  return jsonb_build_object(
    'gross', v_gross,
    'taxable', v_tax,
    'product_gst', v_gross - v_tax,
    'commission', v_comm,
    'platform_fee', round(v_fee, 2),
    'gst_on_fees', v_gstfee,
    'shipping', v_ship,
    'tcs', v_tcs,
    'tds', v_tds,
    'tds_pct', v_tdspct,
    'settlement', v_gross - v_comm - round(v_fee, 2) - v_gstfee - v_ship - v_tcs - v_tds,
    'lines', v_lines
  );
end;
$$;

-- The earnings calculator: one unit at p_price, in p_category, for this seller.
create or replace function finance_estimate(p_seller_id uuid, p_price numeric, p_category_id uuid, p_shipping numeric)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select finance_breakdown(
           jsonb_build_array(jsonb_build_object(
             'gross', p_price, 'qty', 1, 'category_id', p_category_id,
             'commission_pct', coalesce((select commission_pct from categories where id = p_category_id), 0)
           )),
           p_shipping,
           null,
           exists (select 1 from sellers where user_id = p_seller_id and nullif(trim(pan_number), '') is not null),
           finance_rules()
         )
         || jsonb_build_object(
              'commission_pct', coalesce((select commission_pct from categories where id = p_category_id), 0),
              'rules', finance_rules()
            );
$$;

-- ---------------------------------------------------------------------------
-- 3. Commission basis on new orders
-- ---------------------------------------------------------------------------

-- place_order still writes commission on the full price; this corrects it on
-- the way in, so every path that creates order lines follows the setting.
create or replace function order_items_commission_basis()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare s finance_settings;
begin
  select * into s from finance_settings where id = 1;
  if s.commission_basis = 'exclusive' and new.commission_pct is not null then
    new.commission_amount := round((new.line_total / (1 + s.product_gst_pct / 100)) * new.commission_pct / 100)::int;
    new.net_to_seller := new.line_total - new.commission_amount;
  end if;
  return new;
end;
$$;

drop trigger if exists order_items_commission_basis on order_items;
create trigger order_items_commission_basis
  before insert on order_items
  for each row execute function order_items_commission_basis();

-- ---------------------------------------------------------------------------
-- 4. Snapshots
-- ---------------------------------------------------------------------------

create table if not exists order_financial_snapshots (
  order_id     uuid not null references orders (id) on delete cascade,
  seller_id    uuid not null,
  gross        numeric(12, 2) not null,
  taxable      numeric(12, 2) not null,
  product_gst  numeric(12, 2) not null,
  commission   numeric(12, 2) not null,
  platform_fee numeric(12, 2) not null,
  gst_on_fees  numeric(12, 2) not null,
  shipping     numeric(12, 2) not null,
  tcs          numeric(12, 2) not null,
  tds          numeric(12, 2) not null,
  tds_pct      numeric(6, 3) not null,
  settlement   numeric(12, 2) not null,
  lines        jsonb not null,
  rules        jsonb not null,
  computed_at  timestamptz not null default now(),
  posted_txn   uuid,
  posted_at    timestamptz,
  primary key (order_id, seller_id)
);
create index if not exists idx_fin_snapshots_seller on order_financial_snapshots (seller_id, computed_at desc);
create index if not exists idx_fin_snapshots_unposted on order_financial_snapshots (order_id) where posted_at is null;

alter table order_financial_snapshots enable row level security;
revoke all on order_financial_snapshots from anon, authenticated;

create or replace function finance_snapshot_parcel(p_order_id uuid, p_seller_id uuid, p_rules jsonb default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing order_financial_snapshots;
  v_rules    jsonb;
  v_lines    jsonb;
  v_ship     numeric;
  v_tcs      numeric;
  v_pan      boolean;
  b          jsonb;
begin
  select * into v_existing from order_financial_snapshots where order_id = p_order_id and seller_id = p_seller_id;
  if found and v_existing.posted_at is not null then return; end if;  -- final once posted
  v_rules := coalesce(v_existing.rules, p_rules, finance_rules(coalesce((select placed_at from orders where id = p_order_id), now())));

  select coalesce(jsonb_agg(jsonb_build_object(
           'gross', oi.line_total, 'qty', oi.qty, 'commission_pct', coalesce(oi.commission_pct, 0),
           'category_id', p.category_id, 'name', oi.name) order by oi.id), '[]'::jsonb)
    into v_lines
    from order_items oi
    left join products p on p.id = oi.product_id
   where oi.order_id = p_order_id and oi.seller_id = p_seller_id;
  if jsonb_array_length(v_lines) = 0 then return; end if;

  select case when c.seller_pays_shipping then c.seller_shipping_charge else 0 end, c.tcs_amount
    into v_ship, v_tcs
    from order_consignments c where c.order_id = p_order_id and c.seller_id = p_seller_id;
  v_pan := exists (select 1 from sellers where user_id = p_seller_id and nullif(trim(pan_number), '') is not null);

  b := finance_breakdown(v_lines, coalesce(v_ship, 0), v_tcs, v_pan, v_rules);

  insert into order_financial_snapshots as s (
    order_id, seller_id, gross, taxable, product_gst, commission, platform_fee, gst_on_fees,
    shipping, tcs, tds, tds_pct, settlement, lines, rules, computed_at
  ) values (
    p_order_id, p_seller_id, (b->>'gross')::numeric, (b->>'taxable')::numeric, (b->>'product_gst')::numeric,
    (b->>'commission')::numeric, (b->>'platform_fee')::numeric, (b->>'gst_on_fees')::numeric,
    (b->>'shipping')::numeric, (b->>'tcs')::numeric, (b->>'tds')::numeric, (b->>'tds_pct')::numeric,
    (b->>'settlement')::numeric, b->'lines', v_rules, now()
  )
  on conflict (order_id, seller_id) do update set
    gross = excluded.gross, taxable = excluded.taxable, product_gst = excluded.product_gst,
    commission = excluded.commission, platform_fee = excluded.platform_fee, gst_on_fees = excluded.gst_on_fees,
    shipping = excluded.shipping, tcs = excluded.tcs, tds = excluded.tds, tds_pct = excluded.tds_pct,
    settlement = excluded.settlement, lines = excluded.lines, computed_at = now()
  where s.posted_at is null;
end;
$$;

create or replace function order_items_finance_snapshot()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.seller_id is not null then perform finance_snapshot_parcel(new.order_id, new.seller_id); end if;
  return new;
end;
$$;

-- Named to fire after order_items_stamp_tcs (triggers fire alphabetically).
drop trigger if exists order_items_zz_finance_snapshot on order_items;
create trigger order_items_zz_finance_snapshot
  after insert or update of line_total, seller_id, commission_pct on order_items
  for each row execute function order_items_finance_snapshot();

create or replace function order_consignments_finance_snapshot()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform finance_snapshot_parcel(new.order_id, new.seller_id);
  return new;
end;
$$;

drop trigger if exists order_consignments_finance_snapshot on order_consignments;
create trigger order_consignments_finance_snapshot
  after update of seller_shipping_charge, seller_pays_shipping, tcs_amount on order_consignments
  for each row execute function order_consignments_finance_snapshot();

-- ---------------------------------------------------------------------------
-- 5. The ledger
-- ---------------------------------------------------------------------------

create table if not exists ledger_accounts (
  code text primary key,
  name text not null,
  kind text not null check (kind in ('asset', 'liability', 'revenue', 'expense'))
);
insert into ledger_accounts (code, name, kind) values
  ('clearing',             'Customer receipts clearing (Razorpay / COD)', 'asset'),
  ('bank',                 'Bank — seller payouts',                       'asset'),
  ('seller_payable',       'Payable to sellers',                          'liability'),
  ('gst_on_fees_payable',  'GST on commission & fees (output)',           'liability'),
  ('tcs_payable',          'GST TCS payable (section 52)',                'liability'),
  ('tds_payable',          'Income-tax TDS payable (section 194-O)',      'liability'),
  ('commission_revenue',   'Commission revenue',                          'revenue'),
  ('platform_fee_revenue', 'Platform fee revenue',                        'revenue'),
  ('shipping_recovery',    'Delivery charges recovered from sellers',     'revenue'),
  ('seller_adjustments',   'Seller adjustments',                          'expense')
on conflict (code) do nothing;

create table if not exists ledger_transactions (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null check (kind in ('sale', 'payout', 'adjustment', 'reversal')),
  idempotency_key text not null unique,
  order_id        uuid references orders (id),
  seller_id       uuid,
  payout_id       uuid references payouts (id),
  memo            text not null,
  created_by      uuid,
  created_at      timestamptz not null default now()
);
create index if not exists idx_ledger_txn_seller on ledger_transactions (seller_id, created_at desc);
create index if not exists idx_ledger_txn_created on ledger_transactions (created_at desc);

create table if not exists ledger_entries (
  id             bigserial primary key,
  transaction_id uuid not null references ledger_transactions (id),
  account        text not null references ledger_accounts (code),
  seller_id      uuid,
  debit          numeric(12, 2) not null default 0 check (debit >= 0),
  credit         numeric(12, 2) not null default 0 check (credit >= 0),
  check ((debit = 0) <> (credit = 0))
);
create index if not exists idx_ledger_entries_txn on ledger_entries (transaction_id);
create index if not exists idx_ledger_entries_seller on ledger_entries (account, seller_id);

alter table ledger_accounts enable row level security;
alter table ledger_transactions enable row level security;
alter table ledger_entries enable row level security;
revoke all on ledger_accounts, ledger_transactions, ledger_entries from anon, authenticated;

-- Nothing in the ledger is ever edited or removed.
create or replace function ledger_immutable()
returns trigger language plpgsql as $$
begin
  raise exception 'ledger rows are immutable: post a reversing transaction instead';
end;
$$;
drop trigger if exists ledger_transactions_immutable on ledger_transactions;
create trigger ledger_transactions_immutable before update or delete on ledger_transactions
  for each row execute function ledger_immutable();
drop trigger if exists ledger_entries_immutable on ledger_entries;
create trigger ledger_entries_immutable before update or delete on ledger_entries
  for each row execute function ledger_immutable();

-- Every transaction balances, checked when the database transaction commits.
create or replace function ledger_check_balanced()
returns trigger language plpgsql as $$
declare d numeric; c numeric;
begin
  select coalesce(sum(debit), 0), coalesce(sum(credit), 0) into d, c
    from ledger_entries where transaction_id = new.transaction_id;
  if d <> c then
    raise exception 'ledger transaction % does not balance: debits % ≠ credits %', new.transaction_id, d, c;
  end if;
  return null;
end;
$$;
drop trigger if exists ledger_entries_balanced on ledger_entries;
create constraint trigger ledger_entries_balanced after insert on ledger_entries
  deferrable initially deferred
  for each row execute function ledger_check_balanced();

-- Post one transaction. p_entries: [{account, seller_id?, amount}] where a
-- positive amount is a debit and a negative one a credit; zero lines are
-- dropped. Idempotent on p_key: posting the same key again returns the
-- original transaction and changes nothing.
create or replace function ledger_post(
  p_kind text, p_key text, p_memo text, p_entries jsonb,
  p_order_id uuid default null, p_seller_id uuid default null, p_payout_id uuid default null, p_created_by uuid default null
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_id uuid; e jsonb; a numeric;
begin
  select id into v_id from ledger_transactions where idempotency_key = p_key;
  if found then return v_id; end if;
  insert into ledger_transactions (kind, idempotency_key, order_id, seller_id, payout_id, memo, created_by)
  values (p_kind, p_key, p_order_id, p_seller_id, p_payout_id, p_memo, p_created_by)
  returning id into v_id;
  for e in select * from jsonb_array_elements(p_entries) loop
    a := round((e->>'amount')::numeric, 2);
    if a <> 0 then
      insert into ledger_entries (transaction_id, account, seller_id, debit, credit)
      values (v_id, e->>'account', nullif(e->>'seller_id', '')::uuid, greatest(a, 0), greatest(-a, 0));
    end if;
  end loop;
  return v_id;
end;
$$;

-- A seller's balance in the ledger: what Tweekart owes them right now.
create or replace function seller_ledger_balance(p_seller_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(credit - debit), 0) from ledger_entries where account = 'seller_payable' and seller_id = p_seller_id;
$$;

-- ---------------------------------------------------------------------------
-- 6. Posting sales once they clear the hold
-- ---------------------------------------------------------------------------

create or replace function finance_post_eligible()
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  s     order_financial_snapshots;
  v_txn uuid;
  v_no  text;
  n     int := 0;
  v_hold int := (select settlement_hold_days from finance_settings where id = 1);
begin
  for s in
    select f.*
      from order_financial_snapshots f
      join order_consignments c on c.order_id = f.order_id and c.seller_id = f.seller_id
      join orders o on o.id = f.order_id
     where f.posted_at is null
       and c.status = 'delivered'
       and coalesce(c.delivered_at, o.delivered_at) is not null
       and coalesce(c.delivered_at, o.delivered_at) + make_interval(days => v_hold) < now()
       and not exists (
         select 1 from return_items ri join returns r on r.id = ri.return_id
          where ri.order_id = f.order_id and ri.seller_id = f.seller_id and r.status <> 'rejected'
       )
     for update of f skip locked
  loop
    -- A ₹0 parcel (a free test order) settles with nothing to post.
    if s.gross = 0 and s.settlement = 0 then
      update order_financial_snapshots set posted_at = now() where order_id = s.order_id and seller_id = s.seller_id;
      continue;
    end if;
    select order_no into v_no from orders where id = s.order_id;
    v_txn := ledger_post(
      'sale', 'sale:' || s.order_id || ':' || s.seller_id,
      'Order ' || v_no || ' — delivered, return window over',
      jsonb_build_array(
        jsonb_build_object('account', 'clearing',             'amount',  s.gross),
        jsonb_build_object('account', 'seller_payable',       'amount', -s.settlement, 'seller_id', s.seller_id),
        jsonb_build_object('account', 'commission_revenue',   'amount', -s.commission),
        jsonb_build_object('account', 'platform_fee_revenue', 'amount', -s.platform_fee),
        jsonb_build_object('account', 'gst_on_fees_payable',  'amount', -s.gst_on_fees),
        jsonb_build_object('account', 'tcs_payable',          'amount', -s.tcs),
        jsonb_build_object('account', 'tds_payable',          'amount', -s.tds),
        jsonb_build_object('account', 'shipping_recovery',    'amount', -s.shipping)
      ),
      s.order_id, s.seller_id
    );
    update order_financial_snapshots set posted_txn = v_txn, posted_at = now()
     where order_id = s.order_id and seller_id = s.seller_id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Wallet, payouts and adjustments
-- ---------------------------------------------------------------------------

create or replace function seller_wallet(p_seller_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with snaps as (
    select f.settlement, f.posted_at, c.status as parcel_status
      from order_financial_snapshots f
      join order_consignments c on c.order_id = f.order_id and c.seller_id = f.seller_id
     where f.seller_id = p_seller_id
  ),
  open_payouts as (
    select coalesce(sum(net), 0) as amount from payouts where seller_id = p_seller_id and status in ('payable', 'processing')
  )
  select jsonb_build_object(
    'balance',   seller_ledger_balance(p_seller_id),
    'reserved',  (select amount from open_payouts),
    'available', seller_ledger_balance(p_seller_id) - (select amount from open_payouts),
    'pending',   coalesce((select sum(settlement) from snaps where posted_at is null and parcel_status not in ('delivered', 'cancelled')), 0),
    'on_hold',   coalesce((select sum(settlement) from snaps where posted_at is null and parcel_status = 'delivered'), 0),
    'paid',      coalesce((select sum(net) from payouts where seller_id = p_seller_id and status = 'paid'), 0),
    'adjustments', coalesce((
      select sum(e.credit - e.debit) from ledger_entries e join ledger_transactions t on t.id = e.transaction_id
       where t.kind = 'adjustment' and e.account = 'seller_payable' and e.seller_id = p_seller_id
    ), 0)
  );
$$;

-- One payout per seller whose unreserved balance reaches the minimum, to
-- their default bank account. Whole rupees; paise stay in the balance.
create or replace function finance_generate_payouts(p_admin uuid)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare r record; v_amount int; n int := 0; v_min int := (select min_payout from finance_settings where id = 1);
begin
  for r in
    select distinct e.seller_id, s.default_payout_account_id
      from ledger_entries e
      join sellers s on s.user_id = e.seller_id
     where e.account = 'seller_payable' and e.seller_id is not null
  loop
    v_amount := floor((seller_wallet(r.seller_id)->>'available')::numeric)::int;
    if v_amount >= v_min and r.default_payout_account_id is not null then
      insert into payouts (seller_id, period_start, period_end, gross, commission_pct, commission_amount, net, status, bank_account_id)
      values (
        r.seller_id,
        coalesce((select min(created_at)::date from ledger_transactions where seller_id = r.seller_id and kind = 'sale'), current_date),
        current_date, v_amount, 0, 0, v_amount, 'payable', r.default_payout_account_id
      );
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

-- Paid: record the UTR and move the money out of the seller's balance, once.
create or replace function finance_mark_payout_paid(p_payout_id uuid, p_utr text, p_admin uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare p payouts; v_bal numeric;
begin
  select * into p from payouts where id = p_payout_id for update;
  if not found then return 'not_found'; end if;
  if p.status = 'paid' then return 'already_paid'; end if;
  v_bal := seller_ledger_balance(p.seller_id);
  if v_bal < p.net then return 'insufficient_balance'; end if;
  perform ledger_post(
    'payout', 'payout:' || p.id, 'Bank payout, UTR ' || p_utr,
    jsonb_build_array(
      jsonb_build_object('account', 'seller_payable', 'amount', p.net, 'seller_id', p.seller_id),
      jsonb_build_object('account', 'bank', 'amount', -p.net)
    ),
    null, p.seller_id, p.id, p_admin
  );
  update payouts set status = 'paid', utr = p_utr, paid_at = now() where id = p.id;
  return 'ok';
end;
$$;

-- An admin credit (positive) or debit (negative) with a reason the seller sees.
create or replace function finance_adjust(p_seller_id uuid, p_amount numeric, p_reason text, p_reference text, p_admin uuid, p_key text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  if p_amount = 0 then raise exception 'amount_required'; end if;
  return ledger_post(
    'adjustment', p_key,
    p_reason || case when coalesce(trim(p_reference), '') <> '' then ' (ref ' || trim(p_reference) || ')' else '' end,
    jsonb_build_array(
      jsonb_build_object('account', 'seller_payable', 'amount', -p_amount, 'seller_id', p_seller_id),
      jsonb_build_object('account', 'seller_adjustments', 'amount', p_amount)
    ),
    null, p_seller_id, null, p_admin
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Reports
-- ---------------------------------------------------------------------------

create or replace function admin_finance_overview(p_since timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with f as (
    select f.*, c.status as parcel_status
      from order_financial_snapshots f
      join order_consignments c on c.order_id = f.order_id and c.seller_id = f.seller_id
      join orders o on o.id = f.order_id
     where coalesce(o.placed_at, o.created_at) >= p_since and c.status <> 'cancelled'
  )
  select jsonb_build_object(
    'gmv',          coalesce((select sum(gross) from f), 0),
    'commission',   coalesce((select sum(commission) from f), 0),
    'platform_fee', coalesce((select sum(platform_fee) from f), 0),
    'gst_on_fees',  coalesce((select sum(gst_on_fees) from f), 0),
    'tcs',          coalesce((select sum(tcs) from f), 0),
    'tds',          coalesce((select sum(tds) from f), 0),
    'shipping',     coalesce((select sum(shipping) from f), 0),
    'settlement',   coalesce((select sum(settlement) from f), 0),
    'parcels',      (select count(*) from f),
    'pending',      coalesce((select sum(settlement) from f where posted_at is null and parcel_status <> 'delivered'), 0),
    'on_hold',      coalesce((select sum(settlement) from f where posted_at is null and parcel_status = 'delivered'), 0),
    'refunds',      coalesce((select sum(refund_amount) from returns where refunded_at >= p_since), 0),
    'seller_liability', coalesce((select sum(credit - debit) from ledger_entries where account = 'seller_payable'), 0),
    'payouts_open', coalesce((select sum(net) from payouts where status in ('payable', 'processing')), 0),
    'payouts_paid', coalesce((select sum(net) from payouts where status = 'paid' and paid_at >= p_since), 0),
    'trial_balance', (select jsonb_build_object('debits', coalesce(sum(debit), 0), 'credits', coalesce(sum(credit), 0)) from ledger_entries),
    'accounts', (
      select coalesce(jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name, 'kind', a.kind, 'balance', coalesce(b.bal, 0)) order by a.kind, a.code), '[]'::jsonb)
        from ledger_accounts a
        left join (select account, sum(debit - credit) as bal from ledger_entries group by account) b on b.account = a.code
    )
  );
$$;

-- TDS (194-O) and TCS (section 52) per seller per month of the order, for
-- Form 26Q and GSTR-8. Cancelled parcels are out.
create or replace function admin_finance_tax_report(p_since timestamptz)
returns table (month text, seller_id uuid, business_name text, pan_number text, gst_number text,
               parcels bigint, gross numeric, taxable numeric, tcs numeric, tds numeric, commission numeric, gst_on_fees numeric)
language sql
stable
security definer
set search_path = public
as $$
  select to_char(coalesce(o.placed_at, o.created_at) at time zone 'Asia/Kolkata', 'YYYY-MM'), f.seller_id, s.business_name,
         s.pan_number, s.gst_number, count(*), sum(f.gross), sum(f.taxable), sum(f.tcs), sum(f.tds), sum(f.commission), sum(f.gst_on_fees)
    from order_financial_snapshots f
    join order_consignments c on c.order_id = f.order_id and c.seller_id = f.seller_id
    join orders o on o.id = f.order_id
    left join sellers s on s.user_id = f.seller_id
   where coalesce(o.placed_at, o.created_at) >= p_since and c.status <> 'cancelled'
   group by 1, 2, 3, 4, 5
   order by 1 desc, 3;
$$;

-- Lock every function down to the server.
revoke all on function finance_rules(timestamptz) from public, anon, authenticated;
revoke all on function finance_breakdown(jsonb, numeric, numeric, boolean, jsonb) from public, anon, authenticated;
revoke all on function finance_estimate(uuid, numeric, uuid, numeric) from public, anon, authenticated;
revoke all on function finance_snapshot_parcel(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function ledger_post(text, text, text, jsonb, uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function seller_ledger_balance(uuid) from public, anon, authenticated;
revoke all on function finance_post_eligible() from public, anon, authenticated;
revoke all on function seller_wallet(uuid) from public, anon, authenticated;
revoke all on function finance_generate_payouts(uuid) from public, anon, authenticated;
revoke all on function finance_mark_payout_paid(uuid, text, uuid) from public, anon, authenticated;
revoke all on function finance_adjust(uuid, numeric, text, text, uuid, text) from public, anon, authenticated;
revoke all on function admin_finance_overview(timestamptz) from public, anon, authenticated;
revoke all on function admin_finance_tax_report(timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 9. Backfill: every open parcel gets a snapshot under the rules it was sold on
-- ---------------------------------------------------------------------------

-- Orders placed before today were charged commission on the full price;
-- they keep that basis. Everything else follows the current rules.
do $$
declare c record;
begin
  for c in select order_id, seller_id from order_consignments loop
    perform finance_snapshot_parcel(c.order_id, c.seller_id, finance_rules() || jsonb_build_object('commission_basis', 'inclusive'));
  end loop;
end $$;

commit;

-- The poster, every 15 minutes (pg_cron from 082).
select cron.unschedule(jobid) from cron.job where jobname = 'finance-post-eligible';
select cron.schedule('finance-post-eligible', '*/15 * * * *', $cron$ select public.finance_post_eligible(); $cron$);
