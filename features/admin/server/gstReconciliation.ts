import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  GST_TRACKING_FROM,
  addMonths,
  comparePeriods,
  gstr8DueDate,
  istToday,
  periodOf,
  periodsBetween,
  round2 as r2,
  type Period
} from "@/lib/gst/compliance";
import {
  checkParcel,
  checkPayout,
  lineTaxable,
  sellerBalances,
  sortIssues,
  type Issue,
  type ParcelFacts,
  type PayoutFacts
} from "@/lib/gst/reconcile";
import { stateNameFromCode } from "@/lib/gst-state-codes";
import { getGstr8Working } from "./gstr8";
import { generatedForState, listFilingsAndChallans } from "./gstFilings";
import { sellerGstIdentities } from "./gstSellers";

/**
 * Reconciliation: orders ↔ invoices ↔ TCS ↔ settlements ↔ ledger ↔ payouts,
 * and TCS withheld ↔ GSTR-8 ↔ filed ↔ deposited, per month and state.
 *
 * Gathers rows and hands them to the pure rules in lib/gst/reconcile.ts.
 * Read-only. Every read of a column added by a later migration (106 invoice
 * numbers, 107 frozen supplier) tolerates it being absent and skips the check
 * that needs it, rather than failing the page.
 */

/** The newest parcels checked in one page load. */
export const PARCEL_LIMIT = 3000;

export type MonthStateRow = {
  period: Period;
  state_code: string;
  state_name: string;
  due: string;
  /** TCS stamped on parcels delivered in the month (withheld from sellers). */
  withheld: number;
  /** What the GSTR-8 working sheet says today (net × rate, after returns). */
  gstr8: number;
  filed: number | null;
  deposited: number;
};

export type Reconciliation = {
  generatedAt: string;
  parcelsChecked: number;
  truncated: boolean;
  issues: Issue[];
  months: MonthStateRow[];
  ledger: {
    /** TCS credited to tcs_payable by sale postings. */
    tcsFromSales: number;
    /** Σ TCS on settlements marked posted. */
    tcsOnPostedSettlements: number;
    /** Debits on tcs_payable (102's refunds to no-GSTIN sellers, reversals). */
    tcsDebits: number;
    tcsBalance: number;
    /** Everything ever deposited by challan (tax heads only). */
    tcsDeposited: number;
    sellerPayable: number;
    payoutsOpen: number;
    payoutsPaid: number;
  };
  filingsAvailable: boolean;
};

type Cons = {
  order_id: string;
  seller_id: string;
  status: string;
  delivered_at: string | null;
  created_at: string;
  tcs_taxable_value: number | string;
  tcs_rate: number | string;
  tcs_amount: number | string;
  invoice_no?: string | null;
  supplier?: { gstin?: string | null } | null;
};

const IST_MS = 330 * 60 * 1000;
const isMissingColumn = (e: { code?: string } | null) => e?.code === "42703" || e?.code === "PGRST204";

async function pagedAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { code?: string; message: string } | null }>
): Promise<T[]> {
  const out: T[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await build(page * 1000, page * 1000 + 999);
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

export async function getReconciliation(now = new Date()): Promise<Reconciliation> {
  const sb = supabaseAdmin();
  const since = new Date(Date.UTC(GST_TRACKING_FROM.year, GST_TRACKING_FROM.month - 1, 1) - IST_MS).toISOString();

  // --- Parcels, newest first, with the 106/107 columns when they exist. -----
  let invoiceColumns = true;
  const consSelect = (withDocs: boolean) =>
    `order_id, seller_id, status, delivered_at, created_at, tcs_taxable_value, tcs_rate, tcs_amount${withDocs ? ", invoice_no, supplier" : ""}`;
  let cons: Cons[] = [];
  for (let page = 0; page * 1000 < PARCEL_LIMIT; page++) {
    const run = (withDocs: boolean) =>
      sb
        .from("order_consignments")
        .select(consSelect(withDocs))
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .order("order_id")
        .range(page * 1000, page * 1000 + 999);
    let { data, error } = await run(invoiceColumns);
    if (error && isMissingColumn(error) && invoiceColumns) {
      invoiceColumns = false;
      ({ data, error } = await run(false));
    }
    if (error) throw error;
    cons.push(...((data ?? []) as unknown as Cons[]));
    if ((data ?? []).length < 1000) break;
  }
  const truncated = cons.length >= PARCEL_LIMIT;
  cons = cons.slice(0, PARCEL_LIMIT);

  const orderIds = [...new Set(cons.map(c => c.order_id))];
  const orders = new Map<string, { order_no: string; placed_at: string | null }>();
  const taxable = new Map<string, number>();
  const linesRead = new Set<string>();
  const snapshots = new Map<string, { tcs: number; posted_at: string | null; posted_txn: string | null; gross: number }>();
  /** Taxable value of each order line, by line id (for what a refunded return took back). */
  const lineTaxableById = new Map<string, number>();
  /** Lines a refunded return took back (amount > 0 — they got a credit note), per order|seller. */
  const returnedLines = new Map<string, Set<string>>();
  /** Products on each order (for its return window, 114). */
  const productsByOrder = new Map<string, Set<string>>();
  /** Refunded return amounts per order|seller with their refund time. */
  const refundsBy = new Map<string, Array<{ amount: number; refunded_at: string | null }>>();
  const txns = new Map<string, { kind: string; order_id: string | null; seller_id: string | null }>();
  const returnsBy = new Map<string, { return_id: string; status: string }[]>();
  const notes = new Set<string>();
  let notesAvailable = true;

  for (let i = 0; i < orderIds.length; i += 300) {
    const part = orderIds.slice(i, i + 300);
    const [o, items, snaps, tx, rets, cn] = await Promise.all([
      sb.from("orders").select("id, order_no, placed_at, created_at").in("id", part),
      sb.from("order_items").select("id, order_id, seller_id, product_id, line_total, gst_rate_pct").in("order_id", part),
      sb.from("order_financial_snapshots").select("order_id, seller_id, tcs, posted_at, posted_txn, gross").in("order_id", part),
      sb.from("ledger_transactions").select("id, kind, order_id, seller_id").in("order_id", part),
      sb.from("return_items").select("order_id, seller_id, return_id, order_item_id, amount, returns!inner(status, refunded_at)").in("order_id", part).neq("returns.status", "rejected"),
      sb.from("credit_notes").select("return_id, seller_id").in("order_id", part)
    ]);
    if (o.error) throw o.error;
    if (snaps.error) throw snaps.error;
    if (tx.error) throw tx.error;
    if (rets.error) throw rets.error;
    for (const r of (o.data ?? []) as { id: string; order_no: string; placed_at: string | null; created_at: string }[]) {
      orders.set(r.id, { order_no: r.order_no, placed_at: r.placed_at ?? r.created_at });
    }
    if (!items.error) {
      for (const r of (items.data ?? []) as { id: string; order_id: string; seller_id: string; product_id: string | null; line_total: number; gst_rate_pct: number | string | null }[]) {
        const k = `${r.order_id}|${r.seller_id}`;
        if (r.product_id) {
          const set = productsByOrder.get(r.order_id) ?? new Set<string>();
          set.add(r.product_id);
          productsByOrder.set(r.order_id, set);
        }
        linesRead.add(k);
        const t = lineTaxable(Number(r.line_total), r.gst_rate_pct === null ? null : Number(r.gst_rate_pct));
        lineTaxableById.set(r.id, t);
        taxable.set(k, (taxable.get(k) ?? 0) + t);
      }
    }
    for (const r of (snaps.data ?? []) as { order_id: string; seller_id: string; tcs: number | string; posted_at: string | null; posted_txn: string | null; gross: number | string }[]) {
      snapshots.set(`${r.order_id}|${r.seller_id}`, { tcs: Number(r.tcs), posted_at: r.posted_at, posted_txn: r.posted_txn, gross: Number(r.gross) });
    }
    for (const r of (tx.data ?? []) as { id: string; kind: string; order_id: string | null; seller_id: string | null }[]) {
      txns.set(r.id, r);
    }
    for (const r of (rets.data ?? []) as unknown as { order_id: string; seller_id: string; return_id: string; order_item_id: string; amount: number | null; returns: { status: string; refunded_at: string | null } | { status: string; refunded_at: string | null }[] }[]) {
      const rr = Array.isArray(r.returns) ? r.returns[0] : r.returns;
      const st = rr?.status;
      const k = `${r.order_id}|${r.seller_id}`;
      if (st === "refunded" && Number(r.amount ?? 0) > 0) {
        refundsBy.set(k, [...(refundsBy.get(k) ?? []), { amount: Number(r.amount), refunded_at: rr?.refunded_at ?? null }]);
        const set = returnedLines.get(k) ?? new Set<string>();
        set.add(r.order_item_id);
        returnedLines.set(k, set);
      }
      const list = returnsBy.get(k) ?? [];
      if (!list.some(x => x.return_id === r.return_id)) list.push({ return_id: r.return_id, status: st ?? "" });
      returnsBy.set(k, list);
    }
    if (cn.error) notesAvailable = false;
    else for (const r of (cn.data ?? []) as { return_id: string; seller_id: string }[]) notes.add(`${r.return_id}|${r.seller_id}`);
  }

  const identities = await sellerGstIdentities();
  const nameOf = (id: string) => {
    const s = identities.get(id);
    return s ? `${s.business_name}${s.seller_code ? ` (${s.seller_code})` : ""}` : "Unknown seller";
  };

  // Each order's return window — the rule order_return_window_days() uses:
  // the longest among its returnable/replacement listings, never under 7.
  const allProducts = [...new Set([...productsByOrder.values()].flatMap(s => [...s]))];
  const windowOf = new Map<string, number>();
  for (let i = 0; i < allProducts.length; i += 300) {
    const { data } = await sb.from("products").select("id, return_policy, return_window_days").in("id", allProducts.slice(i, i + 300));
    for (const p of (data ?? []) as Array<{ id: string; return_policy: string | null; return_window_days: number | null }>) {
      windowOf.set(p.id, p.return_policy === "non_returnable" ? 7 : Number(p.return_window_days ?? 7));
    }
  }
  const orderWindow = (orderId: string) =>
    Math.max(7, ...[...(productsByOrder.get(orderId) ?? [])].map(id => windowOf.get(id) ?? 7));

  const { data: settings } = await sb.from("finance_settings").select("settlement_hold_days").eq("id", 1).maybeSingle();
  const holdDays = Number((settings as { settlement_hold_days?: number } | null)?.settlement_hold_days ?? 7);

  const reversals = new Set(
    [...txns.values()].filter(t => t.kind === "reversal").map(t => `${t.order_id}|${t.seller_id}`)
  );

  const issues: Issue[] = [];
  for (const c of cons) {
    const k = `${c.order_id}|${c.seller_id}`;
    const snap = snapshots.get(k) ?? null;
    const rets = returnsBy.get(k) ?? [];
    const facts: ParcelFacts = {
      order_id: c.order_id,
      order_no: orders.get(c.order_id)?.order_no ?? c.order_id.slice(0, 8),
      seller_id: c.seller_id,
      seller_name: nameOf(c.seller_id),
      status: c.status,
      placed_at: orders.get(c.order_id)?.placed_at ?? c.created_at,
      delivered_at: c.delivered_at,
      invoice_no: invoiceColumns ? c.invoice_no ?? null : undefined,
      supplier_gstin: invoiceColumns && c.supplier ? c.supplier.gstin ?? null : undefined,
      live_gstin: identities.get(c.seller_id)?.gstin ?? null,
      tcs_taxable_value: Number(c.tcs_taxable_value ?? 0),
      tcs_rate: Number(c.tcs_rate ?? 0),
      tcs_amount: Number(c.tcs_amount ?? 0),
      recomputed_taxable: linesRead.has(k) ? taxable.get(k) ?? 0 : null,
      snapshot: snap,
      sale_txn_exists: !!snap?.posted_txn && txns.get(snap.posted_txn)?.kind === "sale",
      reversal_exists: reversals.has(k),
      // Only a return still in progress holds the settlement (110).
      has_return: rets.some(r => r.status === "requested" || r.status === "approved" || r.status === "received"),
      returned_taxable: [...(returnedLines.get(k) ?? [])].reduce((s, id) => s + (lineTaxableById.get(id) ?? 0), 0),
      return_window_days: orderWindow(c.order_id),
      refunded_after_posting: snap?.posted_at
        ? (refundsBy.get(k) ?? []).filter(x => x.refunded_at && Date.parse(x.refunded_at) > Date.parse(snap.posted_at!)).reduce((s, x) => s + x.amount, 0)
        : 0,
      refunds_without_note: notesAvailable
        ? rets.filter(r => r.status === "refunded" && !notes.has(`${r.return_id}|${c.seller_id}`)).length
        : undefined
    };
    issues.push(...checkParcel(facts, { now, holdDays }));
  }

  // --- Payouts against the ledger. -------------------------------------------
  const payouts = await pagedAll<{ id: string; seller_id: string; status: string; net: number; utr: string | null; created_at: string }>(
    (f, t) => sb.from("payouts").select("id, seller_id, status, net, utr, created_at").order("created_at").range(f, t)
  );
  const payoutTxns = await pagedAll<{ id: string; payout_id: string | null }>(
    (f, t) => sb.from("ledger_transactions").select("id, payout_id").eq("kind", "payout").order("created_at").range(f, t)
  );
  const payoutOfTxn = new Map(payoutTxns.filter(t => t.payout_id).map(t => [t.id, t.payout_id as string]));
  const sellerEntries = await pagedAll<{ transaction_id: string; seller_id: string | null; debit: number | string; credit: number | string }>(
    (f, t) => sb.from("ledger_entries").select("transaction_id, seller_id, debit, credit").eq("account", "seller_payable").order("id").range(f, t)
  );
  const ledgerByPayout = new Map<string, number>();
  for (const e of sellerEntries) {
    const pid = payoutOfTxn.get(e.transaction_id);
    if (pid) ledgerByPayout.set(pid, r2((ledgerByPayout.get(pid) ?? 0) + Number(e.debit)));
  }
  for (const p of payouts) {
    const facts: PayoutFacts = {
      id: p.id,
      seller_id: p.seller_id,
      seller_name: nameOf(p.seller_id),
      status: p.status,
      net: Number(p.net),
      utr: p.utr,
      created_at: p.created_at,
      ledger_amount: ledgerByPayout.get(p.id) ?? null
    };
    issues.push(...checkPayout(facts, now));
  }
  const balances = sellerBalances(sellerEntries.map(e => ({ seller_id: e.seller_id, debit: Number(e.debit), credit: Number(e.credit) })));
  for (const [sellerId, bal] of balances) {
    if (bal < -0.005) {
      issues.push({
        code: "seller_negative_balance",
        level: "danger",
        detail: `The ledger says the seller owes ₹${(-bal).toLocaleString("en-IN")} — more was paid out or debited than was earned.`,
        seller_id: sellerId,
        seller_name: nameOf(sellerId),
        amount: bal
      });
    }
  }

  // --- TCS in the ledger against TCS on settled sales. -----------------------
  const tcsEntries = await pagedAll<{ transaction_id: string; debit: number | string; credit: number | string }>(
    (f, t) => sb.from("ledger_entries").select("transaction_id, debit, credit").eq("account", "tcs_payable").order("id").range(f, t)
  );
  const tcsTxnIds = [...new Set(tcsEntries.map(e => e.transaction_id))];
  const kindOf = new Map<string, string>();
  for (let i = 0; i < tcsTxnIds.length; i += 300) {
    const { data, error } = await sb.from("ledger_transactions").select("id, kind").in("id", tcsTxnIds.slice(i, i + 300));
    if (error) throw error;
    for (const r of (data ?? []) as { id: string; kind: string }[]) kindOf.set(r.id, r.kind);
  }
  let tcsFromSales = 0;
  let tcsDebits = 0;
  let tcsCredits = 0;
  for (const e of tcsEntries) {
    tcsCredits += Number(e.credit);
    tcsDebits += Number(e.debit);
    if (kindOf.get(e.transaction_id) === "sale") tcsFromSales += Number(e.credit);
  }
  const postedSnaps = await pagedAll<{ tcs: number | string }>(
    (f, t) => sb.from("order_financial_snapshots").select("tcs").not("posted_at", "is", null).order("order_id").order("seller_id").range(f, t)
  );
  const tcsOnPostedSettlements = r2(postedSnaps.reduce((s, r) => s + Number(r.tcs), 0));
  if (Math.abs(r2(tcsFromSales) - tcsOnPostedSettlements) > 0.5) {
    issues.push({
      code: "tcs_ledger_vs_sales",
      level: "danger",
      detail: `The ledger credited ₹${r2(tcsFromSales).toLocaleString("en-IN")} TCS from sales; posted settlements withheld ₹${tcsOnPostedSettlements.toLocaleString("en-IN")}.`,
      amount: r2(tcsFromSales - tcsOnPostedSettlements)
    });
  }

  // --- Month × state: withheld, GSTR-8, filed, deposited. --------------------
  const today = istToday(now);
  const current = periodOf(today);
  const periods = comparePeriods(current, GST_TRACKING_FROM) >= 0 ? periodsBetween(GST_TRACKING_FROM, current).slice(-12) : [];
  const [workings, filingsData] = await Promise.all([
    Promise.all(periods.map(p => getGstr8Working(p.year, p.month))),
    listFilingsAndChallans()
  ]);
  const withheld = new Map<string, number>();
  for (const c of cons) {
    if (c.status !== "delivered" || !c.delivered_at) continue;
    const d = new Date(Date.parse(c.delivered_at) + IST_MS);
    const state = identities.get(c.seller_id)?.gstin?.slice(0, 2);
    if (!state) continue;
    const key = `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}|${state}`;
    withheld.set(key, r2((withheld.get(key) ?? 0) + Number(c.tcs_amount)));
  }
  const months: MonthStateRow[] = [];
  periods.forEach((p, i) => {
    const states = new Set<string>();
    for (const r of workings[i].rows) if (r.gstin) states.add(r.gstin.slice(0, 2));
    for (const f of filingsData.filings) if (f.period_year === p.year && f.period_month === p.month) states.add(f.state_code);
    for (const c of filingsData.challans) if (c.period_year === p.year && c.period_month === p.month) states.add(c.state_code);
    for (const k of withheld.keys()) if (k.startsWith(`${p.year}-${p.month}|`)) states.add(k.split("|")[1]);
    for (const s of [...states].sort()) {
      const filing = filingsData.filings.find(f => f.state_code === s && f.period_year === p.year && f.period_month === p.month);
      months.push({
        period: p,
        state_code: s,
        state_name: stateNameFromCode(s) ?? s,
        due: gstr8DueDate(p),
        withheld: withheld.get(`${p.year}-${p.month}|${s}`) ?? 0,
        gstr8: generatedForState(workings[i], s, now).tcs,
        filed: filing ? r2(filing.filed_igst + filing.filed_cgst + filing.filed_sgst) : null,
        deposited: r2(
          filingsData.challans
            .filter(c => c.state_code === s && c.period_year === p.year && c.period_month === p.month)
            .reduce((t, c) => t + c.tax_igst + c.tax_cgst + c.tax_sgst, 0)
        )
      });
    }
  });
  months.sort((a, b) => comparePeriods(b.period, a.period) || a.state_code.localeCompare(b.state_code));

  const tcsDeposited = r2(filingsData.challans.reduce((t, c) => t + c.tax_igst + c.tax_cgst + c.tax_sgst, 0));
  const sellerPayable = r2([...balances.values()].reduce((s, b) => s + b, 0));

  return {
    generatedAt: now.toISOString(),
    parcelsChecked: cons.length,
    truncated,
    issues: sortIssues(issues),
    months,
    ledger: {
      tcsFromSales: r2(tcsFromSales),
      tcsOnPostedSettlements,
      tcsDebits: r2(tcsDebits),
      tcsBalance: r2(tcsCredits - tcsDebits),
      tcsDeposited,
      sellerPayable,
      payoutsOpen: r2(payouts.filter(p => p.status === "payable" || p.status === "processing").reduce((s, p) => s + Number(p.net), 0)),
      payoutsPaid: r2(payouts.filter(p => p.status === "paid").reduce((s, p) => s + Number(p.net), 0))
    },
    filingsAvailable: filingsData.available
  };
}

/** Months a period picker would offer, for the CSV name. */
export function lastPeriod(now = new Date()): Period {
  return addMonths(periodOf(istToday(now)), -1);
}
