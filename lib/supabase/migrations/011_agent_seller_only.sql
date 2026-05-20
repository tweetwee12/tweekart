-- Agent policy: agents only refer B2B sellers, never buyers.
--
-- The agent panel now centres on the seller-referrals table introduced in
-- migration 010. This migration wipes the legacy buyer-referral rows so the
-- B2B account page stops surfacing a stale "your agent" link and so the
-- agent dashboard activity feed has nothing buyer-shaped to show. The table
-- itself is kept (no DROP) so historical agent_ledger entries that reference
-- by-buyer attribution still parse — they just no longer have a backing
-- referral row.

delete from agent_referrals;
