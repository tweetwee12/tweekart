/**
 * The GST enrolment number of a seller with no GSTIN (migration 102).
 *
 * Under Notification 37/2023-Central Tax a person not registered for GST may
 * sell goods through an e-commerce operator — within their own state only —
 * once the GST portal has allotted them an enrolment number. The operator
 * reports their sales in GSTR-8 Table 3.1 by that number.
 *
 * GSTN publishes no format for it, and its own GSTR-8 utility only checks that
 * it is not blank, so the rule here is deliberately loose: letters and digits.
 * Kept in sync with the check constraints in migration 102.
 *
 * Client-safe: the apply form and the account card validate with it too.
 */
export const ENROLMENT_RE = /^[A-Z0-9]{8,25}$/;

export function normalizeEnrolmentId(value: string | null | undefined): string {
  return (value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function isValidEnrolmentId(value: string | null | undefined): boolean {
  return ENROLMENT_RE.test(normalizeEnrolmentId(value));
}

/** How to get one, in the portal's own words. Shown under the field. */
export const ENROLMENT_HOW_TO =
  "Free on gst.gov.in: Services → User Services → Generate User Id for Unregistered Applicant → tick “To apply as a supplier to e-commerce operators”, enter your PAN, and the portal gives you an enrolment number.";
