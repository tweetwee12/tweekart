export type AgentProfile = {
  user_id: string;
  display_name: string;
  referral_code: string;
  commission_pct: number;
};

export type CoinSummary = {
  confirmed_balance: number;       // available: confirmed earnings − confirmed withdrawals − in-flight (pending) withdrawal holds
  confirmed_earned: number;
  confirmed_withdrawn: number;
  pending_earned: number;          // not yet eligible
};

export type LedgerEntry = {
  id: string;
  entry_type: "earn" | "withdraw" | "adjustment" | "reversal";
  status: "pending" | "confirmed" | "rejected";
  amount: number;
  source: string;
  related_order_id: string | null;
  note: string | null;
  created_at: string;
};

export type WithdrawalRequest = {
  id: string;
  amount: number;
  destination: WithdrawalDestination;
  status: "pending" | "approved" | "rejected" | "paid";
  requested_at: string;
  reviewed_at: string | null;
  reviewer_note: string | null;
  paid_at: string | null;
  utr: string | null;
};

export type WithdrawalDestination =
  | { kind: "upi"; vpa: string }
  | { kind: "bank"; account_number: string; ifsc: string; beneficiary_name: string };

export type ReferredSeller = {
  seller_id: string;
  business_name: string;
  registered_at: string;
  total_products: number;
  total_b2b_orders: number;       // distinct B2B orders that contain at least one item from this seller
  total_items_sold: number;       // total qty across this seller's B2B order items
  earnings_credited: number;      // sum of agent_ledger entries tied to those orders (₹)
};

export type ReferredSellerProduct = {
  id: string;
  slug: string;
  name: string;
  condition: "new" | "refurbished";
  price: number;
  mrp: number;
  stock: number;
  images: string[];
  approval_status: "pending" | "approved" | "rejected";
  visible: boolean;
  channel: "b2c" | "b2b";
  b2b_moq: number | null;
};

export function validateWithdrawalDestination(d: unknown): { ok: true; value: WithdrawalDestination } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const obj = (d ?? {}) as Record<string, unknown>;
  if (obj.kind === "upi") {
    const vpa = typeof obj.vpa === "string" ? obj.vpa.trim() : "";
    if (!/^[\w.\-]{2,}@[\w.\-]{2,}$/.test(vpa)) errors.vpa = "Enter a valid UPI VPA (e.g. name@bank)";
    if (Object.keys(errors).length) return { ok: false, errors };
    return { ok: true, value: { kind: "upi", vpa } };
  }
  if (obj.kind === "bank") {
    const account_number = typeof obj.account_number === "string" ? obj.account_number.trim() : "";
    const ifsc = typeof obj.ifsc === "string" ? obj.ifsc.trim().toUpperCase() : "";
    const beneficiary_name = typeof obj.beneficiary_name === "string" ? obj.beneficiary_name.trim() : "";
    if (!/^\d{9,18}$/.test(account_number)) errors.account_number = "9–18 digits";
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) errors.ifsc = "Enter a valid IFSC";
    if (!beneficiary_name) errors.beneficiary_name = "Required";
    if (Object.keys(errors).length) return { ok: false, errors };
    return { ok: true, value: { kind: "bank", account_number, ifsc, beneficiary_name } };
  }
  return { ok: false, errors: { kind: "Pick UPI or bank transfer" } };
}
