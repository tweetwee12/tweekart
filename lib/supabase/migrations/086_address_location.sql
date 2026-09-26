-- 086_address_location.sql
--
-- The point a customer picked for an address — "Use my current location" or
-- the map pin in the Flutter app's address form. Optional: addresses typed by
-- hand (the website, older app builds) have none. Kept so the exact door can
-- be found, e.g. passed to the courier later.

alter table addresses
  add column if not exists latitude  numeric(9, 6) check (latitude between -90 and 90),
  add column if not exists longitude numeric(9, 6) check (longitude between -180 and 180);
