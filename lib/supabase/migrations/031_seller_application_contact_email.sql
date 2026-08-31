-- Seller registration now collects a contact email alongside the phone
-- number (business email may differ from the applicant's login email).
-- Nullable at the DB level — like gst_number, "required" is enforced in
-- the API/form layer, not a NOT NULL constraint, so this migration is safe
-- to apply even with existing pending/approved rows that predate the field.

alter table seller_applications add column if not exists contact_email text;
