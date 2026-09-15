// Customer-facing policy constants. Keep in sync with the SQL functions in
// lib/supabase/migrations/002_payout_earnings_gating.sql — Postgres re-checks
// the same thresholds and the two must agree.

// Days a buyer has to raise a return after delivery. Sellers are not paid out
// for an order until this window has elapsed AND no return is open/refunded
// for it. PRD §14.4.
export const RETURN_WINDOW_DAYS = 7;

// The published revision of the seller policy & agreement (app/(store)/seller-policy).
// Applicants accept this exact version, and it is stored on their application row
// alongside the acceptance timestamp (migration 060) so we can always show which
// text a seller actually agreed to.
//
// Bump BOTH constants together whenever the agreement's terms change materially —
// clause 17 of the agreement promises sellers 15 days' notice before that happens.
export const SELLER_AGREEMENT_VERSION = "2026-09-15";
export const SELLER_AGREEMENT_UPDATED = "15 September 2026"; // display form of the above
