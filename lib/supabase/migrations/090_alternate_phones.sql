-- 090_alternate_phones.sql
--
-- A second phone number for the customer on every delivery address, and for
-- every seller. Ekart requires `consignee_alternate_phone` on each shipment and
-- refuses one equal to the delivery phone ("Phone and Alternate Phone cannot be
-- same"), so the customer now gives one when saving an address and it travels
-- in orders.address_snapshot.alternate_phone to the booking.
--
-- Ekart has no alternate-phone field for the seller side (pickup and return are
-- a registered alias with one phone). The seller's alternate is required before
-- "Ready to ship" and is the fallback consignee alternate for orders placed
-- before customers had to give one.
--
-- Stored as the bare 10-digit mobile number. Nullable: rows that predate this
-- have none; the app requires it on new addresses, new seller applications and
-- at checkout/booking.

alter table addresses
  add column if not exists alternate_phone text
    check (alternate_phone is null or alternate_phone ~ '^[6-9][0-9]{9}$');

alter table seller_applications
  add column if not exists alternate_phone text
    check (alternate_phone is null or alternate_phone ~ '^[6-9][0-9]{9}$');

alter table sellers
  add column if not exists alternate_phone text
    check (alternate_phone is null or alternate_phone ~ '^[6-9][0-9]{9}$');

comment on column addresses.alternate_phone is
  'Second mobile for delivery (090), 10 digits, differs from phone. Sent to Ekart as consignee_alternate_phone.';
comment on column sellers.alternate_phone is
  'Second seller mobile (090), 10 digits. Required before booking; fallback consignee alternate on older orders.';
