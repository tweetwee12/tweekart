// Shared marketplace identity for invoices and similar documents.
//
// Tweekart is a marketplace facilitator: GST on each B2C sale belongs to the
// SELLER, so the customer tax invoice shows the seller's GSTIN per seller (see
// getInvoiceSellerGroups). There is therefore no single platform GSTIN baked in
// here. `platformGstin` is env-driven and only used where Tweekart is the direct
// supplier of record (e.g. B2B); it renders only when set.
export const COMPANY = {
  brandName: "Tweekart",
  legalName: "Tweekart Pvt. Ltd.",
  supportEmail: "support@tweekart.com",
  platformGstin: process.env.COMPANY_GSTIN?.trim() || null
} as const;
