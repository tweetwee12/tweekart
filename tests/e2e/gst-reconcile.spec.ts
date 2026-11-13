import { expect, test } from "@playwright/test";
import { checkParcel, checkPayout, expectedTcsRate, lineTaxable, sellerBalances, sortIssues, type ParcelFacts } from "../../lib/gst/reconcile";

const NOW = new Date("2026-11-08T06:00:00Z");
const opts = { now: NOW, holdDays: 7 };

/** A delivered, invoiced, correctly stamped and posted parcel from a GSTIN holder. */
function clean(over: Partial<ParcelFacts> = {}): ParcelFacts {
  return {
    order_id: "o1",
    order_no: "TK-0001-0001",
    seller_id: "s1",
    seller_name: "Seller One",
    status: "delivered",
    placed_at: "2026-10-01T10:00:00Z",
    delivered_at: "2026-10-05T10:00:00Z",
    invoice_no: "TK001/2627/1",
    supplier_gstin: "19ABCDE1234F1Z5",
    live_gstin: "19ABCDE1234F1Z5",
    tcs_taxable_value: 1000,
    tcs_rate: 0.005,
    tcs_amount: 5,
    recomputed_taxable: 1000,
    snapshot: { tcs: 5, posted_at: "2026-10-13T10:00:00Z", posted_txn: "t1" },
    sale_txn_exists: true,
    reversal_exists: false,
    has_return: false,
    refunds_without_note: 0,
    ...over
  };
}
const codes = (p: ParcelFacts) => checkParcel(p, opts).map(i => i.code);

test.describe("parcel checks", () => {
  test("a clean parcel raises nothing", () => {
    expect(checkParcel(clean(), opts)).toEqual([]);
  });

  test("the stamp's own rules: 0.5% since 10 Jul 2024, 1% before, 0 with no GSTIN; GST extracted at the line rate", () => {
    expect(expectedTcsRate(true, "2024-07-10T00:00:00Z")).toBe(0.005);
    expect(expectedTcsRate(true, "2024-07-09T23:59:59Z")).toBe(0.01);
    expect(expectedTcsRate(false, "2026-10-01T00:00:00Z")).toBe(0);
    expect(lineTaxable(1180, 18)).toBeCloseTo(1000, 6);
    expect(lineTaxable(1180, null)).toBeCloseTo(1000, 6); // pre-103 lines read as 18%
    expect(lineTaxable(1050, 5)).toBeCloseTo(1000, 6);
  });

  test("accepted with no invoice number — but not when the 106 columns could not be read", () => {
    expect(codes(clean({ status: "confirmed", invoice_no: null, snapshot: null }))).toContain("no_invoice");
    expect(codes(clean({ status: "placed", invoice_no: null, snapshot: null }))).not.toContain("no_invoice");
    expect(codes(clean({ invoice_no: undefined }))).not.toContain("no_invoice");
  });

  test("TCS that is not taxable × rate, with the paisa difference", () => {
    const issues = checkParcel(clean({ tcs_amount: 5.5, snapshot: { tcs: 5.5, posted_at: "2026-10-13T10:00:00Z", posted_txn: "t1" } }), opts);
    const arith = issues.find(i => i.code === "tcs_arithmetic");
    expect(arith?.amount).toBe(0.5);
    expect(arith?.level).toBe("danger");
  });

  test("TCS from a seller who had no GSTIN on the invoice is an error; judged on today's GSTIN it is only a warning", () => {
    const frozen = checkParcel(clean({ supplier_gstin: null, live_gstin: null }), opts).find(i => i.code === "tcs_rate");
    expect(frozen?.level).toBe("danger");
    expect(frozen?.detail).toContain("no GSTIN");
    const live = checkParcel(clean({ supplier_gstin: undefined, live_gstin: null }), opts).find(i => i.code === "tcs_rate");
    expect(live?.level).toBe("warning");
    expect(live?.detail).toContain("may have changed");
  });

  test("no TCS withheld from a GSTIN holder", () => {
    const i = checkParcel(clean({ tcs_rate: 0, tcs_amount: 0, snapshot: { tcs: 0, posted_at: "2026-10-13T10:00:00Z", posted_txn: "t1" } }), opts).find(x => x.code === "tcs_rate");
    expect(i?.detail).toContain("No TCS was withheld");
    expect(i?.amount).toBe(5);
  });

  test("order lines that drifted from the stamp by more than a rupee", () => {
    expect(codes(clean({ recomputed_taxable: 1000.9 }))).not.toContain("tcs_taxable_drift");
    expect(codes(clean({ recomputed_taxable: 1100 }))).toContain("tcs_taxable_drift");
  });

  test("settlement TCS that differs from the parcel", () => {
    expect(codes(clean({ snapshot: { tcs: 4, posted_at: null, posted_txn: null } }))).toContain("snapshot_tcs");
  });

  test("after a partial return the settlement withholds TCS on the kept lines only (110)", () => {
    // Rs 1,000 taxable, Rs 400 of it returned and refunded: 0.5% of Rs 600 = Rs 3.
    const kept = { returned_taxable: 400, snapshot: { tcs: 3, posted_at: "2026-10-13T10:00:00Z", posted_txn: "t1", gross: 708 } };
    expect(codes(clean(kept))).not.toContain("snapshot_tcs");
    // Not posted yet, still the whole parcel's: also fine.
    expect(codes(clean({ returned_taxable: 400, snapshot: { tcs: 5, posted_at: null, posted_txn: null } }))).not.toContain("snapshot_tcs");
    // Anything else is still wrong.
    expect(codes(clean({ returned_taxable: 400, snapshot: { tcs: 4, posted_at: null, posted_txn: null } }))).toContain("snapshot_tcs");
  });

  test("a Rs 0 settlement (every line returned) posts nothing, and that is not an error", () => {
    const zero = { snapshot: { tcs: 0, posted_at: "2026-10-13T10:00:00Z", posted_txn: null, gross: 0 }, sale_txn_exists: false, returned_taxable: 1000 };
    expect(codes(clean(zero))).not.toContain("posted_without_sale");
  });

  test("a settlement waits out the order's return window before it is late (114)", () => {
    const unposted = { snapshot: { tcs: 5, posted_at: null, posted_txn: null } };
    // Delivered 5 Oct, checked 8 Nov: 34 days. A 30-day window + 2 days' grace is past.
    expect(codes(clean({ ...unposted, return_window_days: 30 }))).toContain("not_settled");
    // Delivered 20 Oct (19 days ago): late for a 7-day hold, not for a 30-day window.
    expect(codes(clean({ ...unposted, delivered_at: "2026-10-20T10:00:00Z" }))).toContain("not_settled");
    expect(codes(clean({ ...unposted, delivered_at: "2026-10-20T10:00:00Z", return_window_days: 30 }))).not.toContain("not_settled");
  });

  test("a refund after the seller was paid is flagged with the amount to recover", () => {
    const i = checkParcel(clean({ refunded_after_posting: 450 }), opts).find(x => x.code === "refunded_after_settlement");
    expect(i?.level).toBe("danger");
    expect(i?.amount).toBe(450);
    expect(codes(clean({ refunded_after_posting: 0 }))).not.toContain("refunded_after_settlement");
  });

  test("a cancelled parcel's TCS stamp is not checked", () => {
    expect(codes(clean({ status: "cancelled", tcs_amount: 99, snapshot: null }))).toEqual([]);
  });

  test("delivered past the hold and not posted: a warning, or info when a return is holding it", () => {
    const unposted = { snapshot: { tcs: 5, posted_at: null, posted_txn: null } };
    expect(codes(clean(unposted))).toContain("not_settled");
    expect(codes(clean({ ...unposted, has_return: true }))).toEqual(["held_by_return"]);
    // Inside hold + 2 days' grace: nothing yet.
    expect(codes(clean({ ...unposted, delivered_at: "2026-11-01T10:00:00Z" }))).toEqual([]);
  });

  test("posted without a ledger sale; cancelled after posting with no reversal", () => {
    expect(codes(clean({ sale_txn_exists: false }))).toContain("posted_without_sale");
    expect(codes(clean({ status: "cancelled" }))).toContain("posted_cancelled");
    expect(codes(clean({ status: "cancelled", reversal_exists: true }))).not.toContain("posted_cancelled");
  });

  test("a refund with no credit note", () => {
    expect(codes(clean({ refunds_without_note: 1 }))).toContain("credit_note_missing");
    expect(codes(clean({ refunds_without_note: undefined }))).not.toContain("credit_note_missing");
  });
});

test.describe("payout checks", () => {
  const p = { id: "p1", seller_id: "s1", seller_name: "Seller One", net: 900, created_at: "2026-10-20T00:00:00Z" };

  test("paid, with a UTR and a matching ledger entry: nothing", () => {
    expect(checkPayout({ ...p, status: "paid", utr: "UTR123", ledger_amount: 900 }, NOW)).toEqual([]);
  });

  test("paid without a UTR, or without a ledger entry, or for a different amount", () => {
    expect(checkPayout({ ...p, status: "paid", utr: "", ledger_amount: 900 }, NOW).map(i => i.code)).toEqual(["payout_no_utr"]);
    expect(checkPayout({ ...p, status: "paid", utr: "U", ledger_amount: null }, NOW).map(i => i.code)).toEqual(["payout_no_ledger"]);
    const diff = checkPayout({ ...p, status: "paid", utr: "U", ledger_amount: 850 }, NOW);
    expect(diff.map(i => i.code)).toEqual(["payout_ledger_amount"]);
    expect(diff[0].amount).toBe(-50);
  });

  test("ledger moved money for a payout still open; open for over a week", () => {
    expect(checkPayout({ ...p, status: "processing", utr: null, ledger_amount: 900 }, NOW).map(i => i.code)).toContain("ledger_without_payout");
    expect(checkPayout({ ...p, status: "payable", utr: null, ledger_amount: null }, NOW).map(i => i.code)).toEqual(["payout_stale"]);
    expect(checkPayout({ ...p, status: "payable", utr: null, ledger_amount: null, created_at: "2026-11-05T00:00:00Z" }, NOW)).toEqual([]);
  });
});

test.describe("ledger helpers", () => {
  test("seller balance is credits minus debits on seller_payable", () => {
    const b = sellerBalances([
      { seller_id: "s1", debit: 0, credit: 1000 },
      { seller_id: "s1", debit: 900, credit: 0 },
      { seller_id: "s2", debit: 50, credit: 0 },
      { seller_id: null, debit: 5, credit: 0 }
    ]);
    expect(b.get("s1")).toBe(100);
    expect(b.get("s2")).toBe(-50);
  });

  test("errors sort before warnings before notes", () => {
    const sorted = sortIssues([
      { code: "held_by_return", level: "info", detail: "" },
      { code: "not_settled", level: "warning", detail: "" },
      { code: "no_invoice", level: "danger", detail: "" }
    ]);
    expect(sorted.map(i => i.level)).toEqual(["danger", "warning", "info"]);
  });
});
