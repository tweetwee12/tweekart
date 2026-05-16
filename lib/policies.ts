// Customer-facing policy constants. Keep in sync with the SQL functions in
// lib/supabase/migrations/002_payout_earnings_gating.sql — Postgres re-checks
// the same thresholds and the two must agree.

// Days a buyer has to raise a return after delivery. Sellers are not paid out
// for an order until this window has elapsed AND no return is open/refunded
// for it. PRD §14.4.
export const RETURN_WINDOW_DAYS = 7;
