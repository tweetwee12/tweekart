-- Self-referral block at the DB layer (PRD §14.7).
--
-- The application code in features/agent/server.ts already rejects
-- `agent_id === buyer_id`. This CHECK constraint is defence in depth: a
-- direct insert from a stray script or a future code path that forgets the
-- check still gets rejected by Postgres.
--
-- Idempotent. Run once.

alter table agent_referrals
  drop constraint if exists agent_referrals_no_self_referral;

alter table agent_referrals
  add constraint agent_referrals_no_self_referral
  check (agent_id <> buyer_id);
