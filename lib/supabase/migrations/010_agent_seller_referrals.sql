-- Agent → seller referrals.
--
-- Until now agents only referred B2B buyers (agent_referrals.buyer_id). This
-- migration adds a parallel table for sellers the agent has signed up. The
-- agent panel surfaces these sellers' stats (orders, item volume, product
-- count) and lets the agent edit those sellers' listings directly — the
-- product edit goes live immediately (audit-logged), same trust level as an
-- admin edit for that seller's catalog only.

create table if not exists agent_seller_referrals (
  agent_id uuid not null,
  seller_id uuid not null,                       -- references sellers.user_id
  referral_code text not null,
  registered_at timestamptz not null default now(),
  primary key (seller_id)                        -- a seller can only be referred once
);

create index if not exists idx_agent_seller_referrals_agent
  on agent_seller_referrals (agent_id, registered_at desc);

-- Capture the agent referral code on the seller application so we can
-- attribute the seller to an agent at approval time.
alter table seller_applications
  add column if not exists referral_code text;
