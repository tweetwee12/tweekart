-- 116_seller_traffic_ist_days.sql
--
-- The seller dashboard's traffic chart (seller_traffic_series, 062) cut days
-- with date_trunc in the session time zone — UTC — so a "day" ran from 5:30
-- am to 5:30 am India time, and orders (now bucketed by India-time day in
-- features/seller/dashboard.ts) would not line up with it. Pin the function to
-- India time: its day and month buckets become India calendar days/months.

alter function seller_traffic_series(uuid, timestamptz, timestamptz, text) set timezone = 'Asia/Kolkata';
