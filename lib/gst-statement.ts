/**
 * A seller's monthly GST statement (migration 106) — the figures they need for
 * their own GSTR-1 from sales made through Tweekart: every invoice and credit
 * note of the month, sales by place of supply and rate (Table 7, and Table 14
 * for supplies through an e-commerce operator), the HSN summary (Table 12) and
 * documents issued (Table 13).
 *
 * Pure: the server loads the rows (features/seller/gst-statement.ts), this
 * shapes them. Invoice and place/rate figures are the invoice's own, as printed
 * (GST rounded to the rupee per rate); the HSN summary and the CSV are per
 * line, to the paisa, so they can differ from the invoice by under a rupee.
 */

import { round2, taxHeads, taxSummary } from "./gst-invoice";
import { posLabel } from "./gst-state-codes";
import { lineGstPct } from "./pricing";
import { toCsv } from "./csv";

export type StatementLine = { name: string; hsn: string | null; qty: number; line_total: number; gst_rate_pct: number | null };
/** Whether a document charges GST, and from which state — as frozen on it (107). */
export type DocumentSupplier = { chargesGst: boolean; state: string | null };
export type StatementInvoice = {
  invoice_no: string;
  invoice_date: string;
  order_no: string;
  cancelled: boolean;
  pos_code: string | null;
  /** This parcel's share of the coupon, as the order total applies it. */
  discount_factor: number;
  lines: StatementLine[];
  /** The supplier as frozen on this invoice. Omitted: the statement's own. */
  supplier?: DocumentSupplier;
  /** The customer's GSTIN, when they asked for a GST invoice at checkout — a B2B invoice (GSTR-1 Table 4). */
  buyer_gstin?: string | null;
};
export type StatementCreditNote = {
  credit_note_no: string;
  credit_note_date: string;
  invoice_no: string | null;
  pos_code: string | null;
  /** `amount`: what was refunded for the line, GST-inclusive. */
  lines: Array<{ name: string; hsn: string | null; qty: number; amount: number; gst_rate_pct: number | null }>;
  /** The supplier as frozen on this note. Omitted: the statement's own. */
  supplier?: DocumentSupplier;
};
export type StatementInput = {
  /**
   * The seller as they are now — used only for documents that carry no frozen
   * supplier. A seller who registered for GST mid-month keeps their earlier
   * bills of supply untaxed, because each of those carries its own.
   */
  supplierState: string | null;
  /** False for a seller with no GSTIN or a composition one: bills of supply, no tax. */
  chargesGst: boolean;
  invoices: StatementInvoice[];
  creditNotes: StatementCreditNote[];
};

type Heads = { taxable: number; cgst: number; sgst: number; igst: number };
export type PlaceRateRow = Heads & { pos_code: string | null; rate: number };
export type HsnRow = Heads & { hsn: string | null; rate: number; qty: number };
export type DocumentRun = { from: string | null; to: string | null; total: number; cancelled: number };

export type GstStatement = {
  invoices: Array<Heads & { invoice_no: string; invoice_date: string; order_no: string; cancelled: boolean; pos_code: string | null; value: number; buyer_gstin: string | null }>;
  creditNotes: Array<Heads & { credit_note_no: string; credit_note_date: string; invoice_no: string | null; pos_code: string | null; value: number }>;
  byPlaceAndRate: PlaceRateRow[];
  creditByPlaceAndRate: PlaceRateRow[];
  hsn: HsnRow[];
  totals: Heads & { value: number };
  net: Heads;
  documents: { invoices: DocumentRun; creditNotes: DocumentRun };
  /** Per line, for the CSV. */
  csvRows: Array<Array<string | number>>;
};

const zero = (): Heads => ({ taxable: 0, cgst: 0, sgst: 0, igst: 0 });
const add = (a: Heads, b: Heads) => {
  a.taxable = round2(a.taxable + b.taxable);
  a.cgst = round2(a.cgst + b.cgst);
  a.sgst = round2(a.sgst + b.sgst);
  a.igst = round2(a.igst + b.igst);
};

/** The running number at the end of "TK002/2627/12" (or "TK00226271" squashed). */
function runningNo(docNo: string): number {
  const m = /\/(\d+)$/.exec(docNo) ?? /(\d+)$/.exec(docNo);
  return m ? Number(m[1]) : 0;
}
const byRunningNo = (a: string, b: string) => runningNo(a) - runningNo(b) || a.localeCompare(b);

/** One line's own taxable value and heads, to the paisa. */
function lineHeads(value: number, rate: number, chargesGst: boolean, supplier: string | null, pos: string | null): Heads {
  if (!chargesGst) return { taxable: round2(value), cgst: 0, sgst: 0, igst: 0 };
  const gst = (value * rate) / (100 + rate);
  const h = taxHeads(gst, supplier, pos);
  // Unknown state: no head is guessed; the tax stays inside the taxable figure's
  // complement and the row is flagged by its blank place of supply.
  return { taxable: round2(value - gst), cgst: h.cgst, sgst: h.sgst, igst: h.igst };
}

function summaryHeads(
  lines: Array<{ line_total: number; gst_rate_pct: number | null }>,
  factor: number,
  who: DocumentSupplier,
  pos: string | null
): { heads: Heads; perRate: Array<Heads & { rate: number }>; value: number } {
  const value = round2(lines.reduce((s, l) => s + l.line_total * factor, 0));
  if (!who.chargesGst) {
    // A bill of supply: the whole value, no tax, all under the 0 "rate".
    return { heads: { ...zero(), taxable: value }, perRate: [{ ...zero(), taxable: value, rate: 0 }], value };
  }
  const s = taxSummary(lines, factor, who.state, pos);
  return {
    heads: { taxable: s.taxable, cgst: s.cgst, sgst: s.sgst, igst: s.igst },
    perRate: s.rows.map(r => ({ rate: r.rate, taxable: r.taxable, cgst: r.cgst, sgst: r.sgst, igst: r.igst })),
    value
  };
}

function run(numbers: string[], cancelled: number): DocumentRun {
  const sorted = [...numbers].sort(byRunningNo);
  return { from: sorted[0] ?? null, to: sorted[sorted.length - 1] ?? null, total: numbers.length, cancelled };
}

export function buildGstStatement(input: StatementInput): GstStatement {
  const invoices = [...input.invoices].sort((a, b) => byRunningNo(a.invoice_no, b.invoice_no));
  const notes = [...input.creditNotes].sort((a, b) => byRunningNo(a.credit_note_no, b.credit_note_no));

  const placeRate = new Map<string, PlaceRateRow>();
  const creditPlaceRate = new Map<string, PlaceRateRow>();
  const hsn = new Map<string, HsnRow>();
  const totals = { ...zero(), value: 0 };
  const credit = zero();
  const csvRows: Array<Array<string | number>> = [];
  const pos = (code: string | null) => (code ? posLabel(code) : "");
  const current: DocumentSupplier = { chargesGst: input.chargesGst, state: input.supplierState };

  const invoiceRows = invoices.map(inv => {
    const who = inv.supplier ?? current;
    const sum = summaryHeads(inv.lines, inv.discount_factor, who, inv.pos_code);
    if (!inv.cancelled) {
      add(totals, sum.heads);
      totals.value = round2(totals.value + sum.value);
      for (const r of sum.perRate) {
        const key = `${inv.pos_code ?? ""}|${r.rate}`;
        const row = placeRate.get(key) ?? { pos_code: inv.pos_code, rate: r.rate, ...zero() };
        add(row, r);
        placeRate.set(key, row);
      }
    }
    for (const l of inv.lines) {
      const rate = who.chargesGst ? lineGstPct(l.gst_rate_pct) : 0;
      const value = round2(l.line_total * inv.discount_factor);
      const h = lineHeads(value, rate, who.chargesGst, who.state, inv.pos_code);
      if (!inv.cancelled) {
        const key = `${l.hsn ?? ""}|${rate}`;
        const row = hsn.get(key) ?? { hsn: l.hsn, rate, qty: 0, ...zero() };
        add(row, h);
        row.qty += l.qty;
        hsn.set(key, row);
      }
      csvRows.push([
        who.chargesGst ? "Invoice" : "Bill of supply",
        inv.invoice_no,
        inv.invoice_date,
        inv.order_no,
        inv.cancelled ? "Cancelled" : "Issued",
        pos(inv.pos_code),
        l.hsn ?? "",
        l.name,
        l.qty,
        rate,
        h.taxable,
        h.cgst,
        h.sgst,
        h.igst,
        value
      ]);
    }
    return {
      invoice_no: inv.invoice_no,
      invoice_date: inv.invoice_date,
      order_no: inv.order_no,
      cancelled: inv.cancelled,
      pos_code: inv.pos_code,
      value: sum.value,
      buyer_gstin: inv.buyer_gstin ?? null,
      ...sum.heads
    };
  });

  const noteRows = notes.map(cn => {
    const who = cn.supplier ?? current;
    const lines = cn.lines.map(l => ({ line_total: l.amount, gst_rate_pct: l.gst_rate_pct }));
    const sum = summaryHeads(lines, 1, who, cn.pos_code);
    add(credit, sum.heads);
    for (const r of sum.perRate) {
      const key = `${cn.pos_code ?? ""}|${r.rate}`;
      const row = creditPlaceRate.get(key) ?? { pos_code: cn.pos_code, rate: r.rate, ...zero() };
      add(row, r);
      creditPlaceRate.set(key, row);
    }
    for (const l of cn.lines) {
      const rate = who.chargesGst ? lineGstPct(l.gst_rate_pct) : 0;
      const h = lineHeads(l.amount, rate, who.chargesGst, who.state, cn.pos_code);
      csvRows.push([
        "Credit note",
        cn.credit_note_no,
        cn.credit_note_date,
        cn.invoice_no ?? "",
        "Issued",
        pos(cn.pos_code),
        l.hsn ?? "",
        l.name,
        l.qty,
        rate,
        h.taxable,
        h.cgst,
        h.sgst,
        h.igst,
        l.amount
      ]);
    }
    return {
      credit_note_no: cn.credit_note_no,
      credit_note_date: cn.credit_note_date,
      invoice_no: cn.invoice_no,
      pos_code: cn.pos_code,
      value: sum.value,
      ...sum.heads
    };
  });

  const net = zero();
  add(net, totals);
  add(net, { taxable: -credit.taxable, cgst: -credit.cgst, sgst: -credit.sgst, igst: -credit.igst });

  const sortPlace = (a: PlaceRateRow, b: PlaceRateRow) => (a.pos_code ?? "").localeCompare(b.pos_code ?? "") || a.rate - b.rate;
  return {
    invoices: invoiceRows,
    creditNotes: noteRows,
    byPlaceAndRate: [...placeRate.values()].sort(sortPlace),
    creditByPlaceAndRate: [...creditPlaceRate.values()].sort(sortPlace),
    hsn: [...hsn.values()].sort((a, b) => (a.hsn ?? "").localeCompare(b.hsn ?? "") || a.rate - b.rate),
    totals,
    net,
    documents: {
      invoices: run(invoices.map(i => i.invoice_no), invoices.filter(i => i.cancelled).length),
      creditNotes: run(notes.map(n => n.credit_note_no), 0)
    },
    csvRows
  };
}

const CSV_HEADER = [
  "Document",
  "Number",
  "Date",
  "Order",
  "Status",
  "Place of supply",
  "HSN",
  "Item",
  "Qty",
  "GST rate %",
  "Taxable value",
  "CGST",
  "SGST",
  "IGST",
  "Value"
];

/** One row per invoice / credit note line, for a spreadsheet (lib/csv: quoted, BOM for Excel). */
export function statementCsv(s: GstStatement): string {
  return toCsv(CSV_HEADER, s.csvRows);
}

/** "2026-10" → its first and last day; null for anything else. */
export function monthRange(month: string): { from: string; to: string; label: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const label = new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
  return { from: `${m[1]}-${m[2]}-01`, to: `${m[1]}-${m[2]}-${String(last).padStart(2, "0")}`, label };
}
