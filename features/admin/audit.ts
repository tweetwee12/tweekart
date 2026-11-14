import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

export type AuditEntity =
  | "product"
  | "catalog_product"
  | "seller"
  | "category"
  | "seller_application"
  | "seller_profile_change"
  | "b2b_application"
  | "order"
  | "b2b_order"
  | "b2b_payment"
  | "payout"
  | "agent_withdrawal"
  | "cms_section"
  | "banner"
  | "coupon"
  | "review"
  | "refund"
  | "return"
  | "gst_rate_reference"
  | "gstr8_export"
  | "hsn_code"
  | "push_campaign"
  // The seller financial system (083).
  | "finance_settings"
  | "seller_signup_settings"
  | "platform_fee_rule"
  | "ledger_adjustment"
  // A customer deleting their own account (091).
  | "customer"
  // Admin → Sales report downloads (097): they carry customer and seller money.
  | "sales_report"
  // GST compliance (105): returns filed, challans paid, the TCS ledger export.
  | "gst_filing"
  | "gst_challan"
  | "tcs_ledger"
  // A seller's TCS/GST mismatch complaint (108).
  | "gst_dispute"
  // Admin → GST → Invoice register CSV: every seller's documents and buyers' GSTINs.
  | "invoice_register";

export type AuditAction =
  | "push_send"
  // Finance (083): rates, fee rules, payout runs and balance adjustments.
  | "finance_settings_update"
  | "seller_signup_settings_update"
  | "fee_rule_create"
  | "fee_rule_end"
  | "payout_generate"
  | "adjustment_create"
  // A campaign scheduled for later, or cancelled before it went out (082).
  | "push_schedule"
  | "push_cancel"
  | "approve"
  | "reject"
  | "suspend"
  | "unsuspend"
  | "status_override"
  // A seller cancelling their own part of an order (117); the actor is the seller.
  | "seller_cancel"
  | "commission_set"
  | "price_set"
  | "verify_payment"
  | "process"
  | "mark_paid"
  | "cms_reorder"
  | "cms_toggle"
  | "cms_payload_update"
  | "cms_create"
  | "cms_delete"
  | "footer_update"
  | "banner_create"
  | "banner_update"
  | "banner_delete"
  | "coupon_create"
  | "coupon_update"
  | "coupon_delete"
  | "return_received"
  | "refund_initiated"
  | "product_update"
  | "product_delete"
  | "catalog_promote"
  | "catalog_unpromote"
  | "catalog_create"
  | "catalog_update"
  | "catalog_retire"
  | "catalog_restore"
  | "gst_rate_upsert"
  | "gst_rate_delete"
  | "export"
  | "attribute_upsert"
  | "attribute_delete"
  | "category_create"
  | "category_update"
  | "category_delete"
  | "pickup_address_update"
  // A seller's pickup address filed with Ekart (migration 068's alias). The
  // payload keeps the alias, because that is what every later shipment names
  // as its pickup and return location.
  | "pickup_ekart_register"
  // The only admin action that removes an account outright (migration 072).
  // Its payload carries the per-table row counts, because after the fact the
  // audit entry is the only remaining record that the seller existed.
  | "seller_delete"
  // A customer deleted their own account (migration 091): the actor is the
  // customer, and the per-table counts are the only record left of them.
  | "account_self_delete"
  // A GST rate set against an HSN code (migration 076). Logged because the
  // rate lands on invoices, so "who said 12%" has to be answerable.
  | "hsn_rate_set"
  // GST compliance (105). A filing record locks its month's GSTR-8 draft, so
  // recording, correcting and unlocking one are each logged with the values
  // they replaced; a challan deleted keeps its whole row in the payload.
  | "gst_filing_record"
  | "gst_filing_correct"
  | "gst_period_lock"
  | "gst_period_unlock"
  | "gst_challan_add"
  | "gst_challan_delete"
  // Answering (resolving, rejecting or re-opening) a seller's GST dispute (108).
  | "gst_dispute_answer";

// Single entry point for every admin mutation's audit trail.
// Every approve/reject/suspend/override route MUST call this in the same handler.
export async function writeAuditLog(opts: {
  actor_user_id: string;
  entity_type: AuditEntity;
  entity_id: string | null;
  action: AuditAction;
  payload?: Record<string, unknown>;
}): Promise<void> {
  const sb = await supabaseServer();
  const { error } = await sb.from("audit_logs").insert({
    actor_user_id: opts.actor_user_id,
    entity_type: opts.entity_type,
    entity_id: opts.entity_id,
    action: opts.action,
    payload: opts.payload ?? {}
  });
  if (error) {
    // Audit failures must surface — they're load-bearing for compliance.
    throw new Error(`Audit log failed: ${error.message}`);
  }
}
