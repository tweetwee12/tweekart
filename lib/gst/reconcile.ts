/**
 * Reconciliation checks: does each parcel's invoice, TCS stamp, settlement and
 * ledger posting agree with the others, and does each payout agree with the
 * ledger and the bank?
 *
 * Pure functions over plain facts — the server gathers the rows
 * (features/admin/server/gstReconciliation.ts), these decide what disagrees.
 * Kept free of the database so every rule is unit-tested
 * (tests/e2e/gst-reconcile.spec.ts) and states exactly what it compares.
 *
 * The TCS rules mirror the database's own stamp (`order_consignment_stamp_tcs`,
 * migrations 075/102/103): taxable value = Σ line_total ÷ (1 + line GST%),
 * rate 1% before 10 July 2024 and 0.5% from it, 0 for a supplier with no
 * GSTIN, amount = round(taxable × rate, 2).
 */

export type Level = "danger" | "warning" | "info";

export type IssueCode =
  | "no_invoice"
  | "tcs_arithmetic"
  | "tcs_taxable_drift"
  | "tcs_rate"
  | "snapshot_tcs"
  | "not_settled"
  | "held_by_return"
  | "posted_without_sale"
  | "posted_cancelled"
  | "credit_note_missing"
  | "payout_no_utr"
  | "payout_no_ledger"
  | "payout_ledger_amount"
  | "ledger_without_payout"
  | "payout_stale"
  | "seller_negative_balance"
  | "tcs_ledger_vs_sales";

export const ISSUE_LABEL: Record<IssueCode, string> = {
  no_invoice: "Accepted parcel has no invoice number",
  tcs_arithmetic: "TCS amount is not taxable value × rate",
  tcs_taxable_drift: "TCS taxable value no longer matches the order lines",
  tcs_rate: "TCS rate does not match the seller's GSTIN",
  snapshot_tcs: "Settlement TCS differs from the parcel's TCS",
  not_settled: "Delivered, past the hold period, not settled",
  held_by_return: "Settlement held by a return",
  posted_without_sale: "Settlement marked posted, no ledger sale entry",
  posted_cancelled: "Cancelled parcel was settled and not reversed",
  credit_note_missing: "Refunded return has no credit note",
  payout_no_utr: "Payout marked paid without a UTR",
  payout_no_ledger: "Payout marked paid, no ledger entry",
  payout_ledger_amount: "Ledger payout amount differs from the payout",
  ledger_without_payout: "Ledger shows a payout the payout record does not",
  payout_stale: "Payout generated but not sent for over a week",
  seller_negative_balance: "Seller balance is negative",
  tcs_ledger_vs_sales: "TCS in the ledger differs from TCS on settled sales"
};

export type Issue = {
  code: IssueCode;
  level: Level;
  detail: string;
  order_id?: string;
  order_no?: string;
  seller_id?: string;
  seller_name?: string;
  payout_id?: string;
  /** The rupee difference or amount at stake, when there is one. */
  amount?: number;
};

const LIVE = new Set(["confirmed", "packed", "shipped", "delivered"]);
const DAY_MS = 24 * 60 * 60 * 1000;
const RATE_CHANGE = Date.parse("2024-07-10T00:00:00Z");

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const rs = (n: number) => `₹${round2(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The rate the database stamps for a supplier, by GSTIN and order date. */
export function expectedTcsRate(hasGstin: boolean, placedAt: string | null): number {
  if (!hasGstin) return 0;
  return placedAt && Date.parse(placedAt) < RATE_CHANGE ? 0.01 : 0.005;
}

/** Taxable value of a GST-inclusive line, as the stamp computes it. */
export function lineTaxable(lineTotal: number, gstRatePct: number | null): number {
  return lineTotal / (1 + (gstRatePct ?? 18) / 100);
}

export type ParcelFacts = {
  order_id: string;
  order_no: string;
  seller_id: string;
  seller_name: string;
  status: string;
  placed_at: string | null;
  delivered_at: string | null;
  /** undefined: the invoice columns (106) could not be read, so the check is skipped. */
  invoice_no?: string | null;
  /**
   * The GSTIN frozen on the parcel when its invoice was numbered (107):
   * a string, null for "no GSTIN then", undefined when nothing was frozen.
   */
  supplier_gstin?: string | null;
  /** The seller's GSTIN today. */
  live_gstin: string | null;
  tcs_taxable_value: number;
  tcs_rate: number;
  tcs_amount: number;
  /** Σ taxable of the parcel's order lines today; null if the lines could not be read. */
  recomputed_taxable: number | null;
  snapshot: { tcs: number; posted_at: string | null; posted_txn: string | null } | null;
  /** A ledger 'sale' transaction exists for the snapshot's posted_txn. */
  sale_txn_exists: boolean;
  /** A ledger 'reversal' transaction exists for this order and seller. */
  reversal_exists: boolean;
  /** Any return on the order touching this seller that is not rejected. */
  has_return: boolean;
  /** Refunded returns with this seller's goods and no credit note; undefined when 106 is absent. */
  refunds_without_note?: number;
};

export function checkParcel(p: ParcelFacts, opts: { now: Date; holdDays: number }): Issue[] {
  const out: Issue[] = [];
  const base = { order_id: p.order_id, order_no: p.order_no, seller_id: p.seller_id, seller_name: p.seller_name };
  const push = (code: IssueCode, level: Level, detail: string, amount?: number) =>
    out.push({ code, level, detail, ...base, ...(amount !== undefined ? { amount: round2(amount) } : {}) });
  const cancelled = p.status === "cancelled";

  if (p.invoice_no === null && LIVE.has(p.status)) {
    push("no_invoice", "danger", `Parcel is ${p.status} but was never given an invoice number.`);
  }

  if (!cancelled) {
    const expectedAmount = round2(p.tcs_taxable_value * p.tcs_rate);
    if (Math.abs(expectedAmount - p.tcs_amount) > 0.01) {
      push(
        "tcs_arithmetic",
        "danger",
        `TCS ${rs(p.tcs_amount)} on taxable ${rs(p.tcs_taxable_value)} at ${(p.tcs_rate * 100).toFixed(2)}% should be ${rs(expectedAmount)}.`,
        p.tcs_amount - expectedAmount
      );
    }
    if (p.recomputed_taxable !== null && Math.abs(round2(p.recomputed_taxable) - p.tcs_taxable_value) > 1) {
      push(
        "tcs_taxable_drift",
        "warning",
        `Stamped taxable ${rs(p.tcs_taxable_value)}, the order lines now add up to ${rs(p.recomputed_taxable)}.`,
        p.recomputed_taxable - p.tcs_taxable_value
      );
    }

    const frozen = p.supplier_gstin !== undefined;
    const gstin = frozen ? p.supplier_gstin : p.live_gstin;
    const expectedRate = expectedTcsRate(!!gstin, p.placed_at);
    if (Math.abs(expectedRate - p.tcs_rate) > 1e-6) {
      const what =
        p.tcs_rate > 0
          ? `TCS was taken at ${(p.tcs_rate * 100).toFixed(2)}% from a seller with no GSTIN`
          : `No TCS was withheld although the seller has GSTIN ${gstin}`;
      push(
        "tcs_rate",
        frozen ? "danger" : "warning",
        frozen ? `${what} on the invoice.` : `${what} today — their GSTIN may have changed since the order.`,
        round2(p.tcs_taxable_value * expectedRate) - p.tcs_amount
      );
    }

    if (p.snapshot && Math.abs(p.snapshot.tcs - p.tcs_amount) > 0.01) {
      push(
        "snapshot_tcs",
        "danger",
        `The seller's settlement withholds ${rs(p.snapshot.tcs)} TCS, the parcel says ${rs(p.tcs_amount)}.`,
        p.snapshot.tcs - p.tcs_amount
      );
    }
  }

  if (p.status === "delivered" && p.delivered_at && !p.snapshot?.posted_at) {
    const days = Math.floor((opts.now.getTime() - Date.parse(p.delivered_at)) / DAY_MS);
    // Two days' grace beyond the hold: posting runs every 15 minutes, but a
    // return window that ends at midnight should not flash red at 00:01.
    if (days > opts.holdDays + 2) {
      if (p.has_return) {
        push(
          "held_by_return",
          "info",
          `Delivered ${days} days ago; a return on the order holds the whole parcel's settlement, even for items not returned.`
        );
      } else {
        push("not_settled", "warning", `Delivered ${days} days ago and still not posted to the seller's ledger.`);
      }
    }
  }

  if (p.snapshot?.posted_at && !p.sale_txn_exists) {
    push("posted_without_sale", "danger", "The settlement says it was posted, but the ledger has no sale transaction for it.");
  }
  if (cancelled && p.snapshot?.posted_at && !p.reversal_exists) {
    push("posted_cancelled", "danger", "The parcel was cancelled after its settlement was posted, and no reversal was posted.");
  }
  if ((p.refunds_without_note ?? 0) > 0) {
    push(
      "credit_note_missing",
      "danger",
      `${p.refunds_without_note} refunded return${p.refunds_without_note === 1 ? "" : "s"} with this seller's goods and no credit note.`
    );
  }
  return out;
}

export type PayoutFacts = {
  id: string;
  seller_id: string;
  seller_name: string;
  status: string;
  net: number;
  utr: string | null;
  created_at: string;
  /** Σ seller_payable debits of the ledger 'payout' transaction for this payout; null when there is none. */
  ledger_amount: number | null;
};

export function checkPayout(p: PayoutFacts, now: Date): Issue[] {
  const out: Issue[] = [];
  const base = { payout_id: p.id, seller_id: p.seller_id, seller_name: p.seller_name };
  if (p.status === "paid") {
    if (!p.utr?.trim()) out.push({ code: "payout_no_utr", level: "danger", detail: `${rs(p.net)} paid with no bank reference.`, amount: p.net, ...base });
    if (p.ledger_amount === null) {
      out.push({ code: "payout_no_ledger", level: "danger", detail: `${rs(p.net)} marked paid but never taken off the seller's balance.`, amount: p.net, ...base });
    } else if (Math.abs(p.ledger_amount - p.net) > 0.01) {
      out.push({
        code: "payout_ledger_amount",
        level: "danger",
        detail: `Payout ${rs(p.net)}, ledger ${rs(p.ledger_amount)}.`,
        amount: round2(p.ledger_amount - p.net),
        ...base
      });
    }
  } else {
    if (p.ledger_amount !== null) {
      out.push({
        code: "ledger_without_payout",
        level: "danger",
        detail: `The ledger took ${rs(p.ledger_amount)} off the seller's balance, but the payout is still ${p.status}.`,
        amount: p.ledger_amount,
        ...base
      });
    }
    const days = Math.floor((now.getTime() - Date.parse(p.created_at)) / DAY_MS);
    if ((p.status === "payable" || p.status === "processing") && days > 7) {
      out.push({ code: "payout_stale", level: "warning", detail: `${rs(p.net)} ${p.status} for ${days} days.`, amount: p.net, ...base });
    }
  }
  return out;
}

/** Seller balances from seller_payable entries: credit − debit, per seller. */
export function sellerBalances(entries: { seller_id: string | null; debit: number; credit: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of entries) {
    if (!e.seller_id) continue;
    out.set(e.seller_id, round2((out.get(e.seller_id) ?? 0) + e.credit - e.debit));
  }
  return out;
}

const ORDER: Record<Level, number> = { danger: 0, warning: 1, info: 2 };

export function sortIssues(list: Issue[]): Issue[] {
  return [...list].sort(
    (a, b) => ORDER[a.level] - ORDER[b.level] || a.code.localeCompare(b.code) || (a.order_no ?? "").localeCompare(b.order_no ?? "")
  );
}
