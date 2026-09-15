-- 060_seller_agreement_acceptance.sql
-- Records which revision of the seller policy & agreement (/seller-policy) an
-- applicant accepted, and when. The apply form now requires the checkbox, and
-- submitSellerApplication() stamps both columns from SELLER_AGREEMENT_VERSION
-- in lib/policies.ts — keep that constant and this data in mind together: the
-- version string stored here is what tells us which text the seller actually
-- agreed to after the page has been revised.
--
-- APPLY THIS BEFORE DEPLOYING the matching app code. The insert in
-- submitSellerApplication() writes these columns unconditionally, so without
-- them every seller application fails with "column does not exist".
--
-- Existing rows keep NULL on both columns: those applications predate the
-- checkbox and there is no acceptance to backfill — NULL is the honest record.
--
-- Idempotent: re-running is a no-op.

begin;

alter table seller_applications
  add column if not exists agreement_version text,
  add column if not exists agreement_accepted_at timestamptz;

comment on column seller_applications.agreement_version is
  'Revision of the seller policy & agreement the applicant accepted (SELLER_AGREEMENT_VERSION in lib/policies.ts). NULL for applications submitted before the acceptance checkbox existed.';
comment on column seller_applications.agreement_accepted_at is
  'When the applicant ticked the agreement checkbox. NULL for applications submitted before the checkbox existed.';

commit;
