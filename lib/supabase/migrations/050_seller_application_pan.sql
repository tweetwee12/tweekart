-- Seller registration now collects the business PAN alongside the GSTIN.
-- PAN is the seller's permanent tax identity: it is what payouts/TDS are
-- reported against, and unlike GST it has no turnover exemption — every
-- seller has one. Required at the app layer (see submitSellerApplication),
-- nullable here so the migration is safe to apply over the existing
-- pending/approved rows that predate the field (same approach as 031's
-- contact_email).
--
-- Stored uppercase, 10 characters, format AAAAA9999A. When a GSTIN is also
-- supplied the two must agree — characters 3-12 of a GSTIN are the holder's
-- PAN — which submitSellerApplication cross-checks.

alter table seller_applications add column if not exists pan_number text;
