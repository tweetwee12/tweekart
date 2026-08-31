-- The `returns` table came up with RLS enabled and zero policies attached
-- (same condition as gst_rate_reference/stock_ledger, fixed in migration
-- 040 — see that file for the root-cause explanation). This one is more
-- severe: it doesn't just make the admin Returns page (listAdminReturns,
-- features/admin/server/returns.ts) silently show zero rows — it outright
-- BLOCKS the customer "request a return" INSERT (features/orders/server.ts),
-- since that write also runs on the RLS-restricted `authenticated` role via
-- supabaseServer(). Verified directly: as the `authenticated` role, a real
-- row was invisible to SELECT, and an INSERT failed with "new row violates
-- row-level security policy for table returns".
--
-- Disabling RLS matches this codebase's actual security model (app-layer
-- auth, not per-table RLS) and how every adjacent table (orders,
-- order_items, b2b_order_items, ...) already works.

alter table returns disable row level security;
