/**
 * A seller's monthly GST statement (migration 106) — the figures they need for
 * their own GSTR-1 from sales made through Tweekart: every invoice and credit
 * note of the month, sales by place of supply and rate (Table 7, and Table 14
 * for supplies through an e-commerce operator), the HSN summary (Table 12) and
 * documents issued (Table 13).
 *
 * Each document is sorted into the GSTR-1 table it belongs in: an invoice
 * with the buyer's GSTIN is B2B (Table 4, invoice-wise); an inter-State one to
 * a consumer worth more than Rs 1 lakh is B2C large (Table 5, invoice-wise);
 * every other consumer invoice is summed by place of supply and rate (Table
 * 7). A credit note to a registered buyer is Table 9B; consumer credit notes
 * come off Table 7. Table 14 (supplies through Tweekart) is all of them, net.
 * A bill of supply is in none of them (its seller files no GSTR-1), and stays
 * in the place-and-rate figures at 0% as their turnover.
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
import type { XlsxSheet } from "./xlsx";

export type StatementLine = { name: string; hsn: string | null; qty: number; line_total: number; gst_rate_pct: number | null };
/** Whether a document charges GST, and from which state — as frozen on it (107). */
export type DocumentSupplier = { chargesGst: boolean; state: string | null };
export type StatementInvoice = {
  /** The order the invoice is part of — for links; not used in any figure. */
  order_id?: string;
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
  /** For links; not used in any figure. */
  id?: string;
  order_id?: string;
  order_no?: string;
  credit_note_no: string;
  credit_note_date: string;
  invoice_no: string | null;
  pos_code: string | null;
  /** `amount`: what was refunded for the line, GST-inclusive. */
  lines: Array<{ name: string; hsn: string | null; qty: number; amount: number; gst_rate_pct: number | null }>;
  /** The supplier as frozen on this note. Omitted: the statement's own. */
  supplier?: DocumentSupplier;
  /** The GSTIN on the order it adjusts: a credit note to a registered buyer (Table 9B). */
  buyer_gstin?: string | null;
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

/** Where a document is reported in the seller's GSTR-1. */
export type Gstr1Table = "4 (B2B)" | "5 (B2C large)" | "7 (B2C)" | "9B (registered)" | "Bill of supply";
/** Table 4: one row per invoice and rate. `value` is the whole invoice's, as the table asks. */
export type B2bRow = Heads & {
  buyer_gstin: string;
  invoice_no: string;
  invoice_date: string;
  order_no: string;
  value: number;
  pos_code: string | null;
  rate: number;
};
/** Table 5: one row per invoice and rate. */
export type B2clRow = Heads & { invoice_no: string; invoice_date: string; order_no: string; value: number; pos_code: string | null; rate: number };
/** Table 9B, registered: one row per credit note and rate. */
export type CdnrRow = Heads & {
  buyer_gstin: string;
  credit_note_no: string;
  credit_note_date: string;
  invoice_no: string | null;
  value: number;
  pos_code: string | null;
  rate: number;
};

/**
 * GSTR-1 Table 5 takes an inter-State invoice to an unregistered buyer when its
 * value is MORE than Rs 1 lakh (lowered from Rs 2.5 lakh from 1 August 2024).
 */
export const B2CL_THRESHOLD = 100_000;

export type GstStatement = {
  invoices: Array<
    Heads & {
      order_id: string | null;
      invoice_no: string;
      invoice_date: string;
      order_no: string;
      cancelled: boolean;
      pos_code: string | null;
      value: number;
      buyer_gstin: string | null;
      gstr1_table: Gstr1Table;
    }
  >;
  creditNotes: Array<
    Heads & {
      id: string | null;
      order_id: string | null;
      order_no: string | null;
      credit_note_no: string;
      credit_note_date: string;
      invoice_no: string | null;
      pos_code: string | null;
      value: number;
      buyer_gstin: string | null;
      gstr1_table: Gstr1Table;
    }
  >;
  /** Table 7: consumer invoices (and bills of supply, at 0%) by place of supply and rate. */
  byPlaceAndRate: PlaceRateRow[];
  /** Consumer credit notes by place of supply and rate — they come off Table 7. */
  creditByPlaceAndRate: PlaceRateRow[];
  b2b: B2bRow[];
  b2cl: B2clRow[];
  cdnr: CdnrRow[];
  hsn: HsnRow[];
  totals: Heads & { value: number };
  /** Table 14: every supply through Tweekart less every credit note. */
  net: Heads;
  /** Table 7 less consumer credit notes. */
  b2cNet: Heads;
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

/** Which GSTR-1 table an invoice goes in (see the file's header). */
function invoiceTable(who: DocumentSupplier, buyerGstin: string | null | undefined, pos: string | null, value: number): Gstr1Table {
  if (!who.chargesGst) return "Bill of supply";
  if (buyerGstin) return "4 (B2B)";
  if (value > B2CL_THRESHOLD && taxHeads(0, who.state, pos).kind === "inter") return "5 (B2C large)";
  return "7 (B2C)";
}

function creditNoteTable(who: DocumentSupplier, buyerGstin: string | null | undefined): Gstr1Table {
  if (!who.chargesGst) return "Bill of supply";
  return buyerGstin ? "9B (registered)" : "7 (B2C)";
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
  const b2b: B2bRow[] = [];
  const b2cl: B2clRow[] = [];
  const cdnr: CdnrRow[] = [];
  const totals = { ...zero(), value: 0 };
  const credit = zero();
  const b2cNet = zero();
  const csvRows: Array<Array<string | number>> = [];
  const pos = (code: string | null) => (code ? posLabel(code) : "");
  const current: DocumentSupplier = { chargesGst: input.chargesGst, state: input.supplierState };

  const invoiceRows = invoices.map(inv => {
    const who = inv.supplier ?? current;
    const sum = summaryHeads(inv.lines, inv.discount_factor, who, inv.pos_code);
    const table = invoiceTable(who, inv.buyer_gstin, inv.pos_code, sum.value);
    if (!inv.cancelled) {
      add(totals, sum.heads);
      totals.value = round2(totals.value + sum.value);
      for (const r of sum.perRate) {
        const heads = { taxable: r.taxable, cgst: r.cgst, sgst: r.sgst, igst: r.igst };
        const doc = {
          invoice_no: inv.invoice_no,
          invoice_date: inv.invoice_date,
          order_no: inv.order_no,
          value: sum.value,
          pos_code: inv.pos_code,
          rate: r.rate
        };
        if (table === "4 (B2B)") b2b.push({ buyer_gstin: inv.buyer_gstin!, ...doc, ...heads });
        else if (table === "5 (B2C large)") b2cl.push({ ...doc, ...heads });
        else {
          const key = `${inv.pos_code ?? ""}|${r.rate}`;
          const row = placeRate.get(key) ?? { pos_code: inv.pos_code, rate: r.rate, ...zero() };
          add(row, r);
          placeRate.set(key, row);
          add(b2cNet, heads);
        }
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
        value,
        inv.buyer_gstin ?? "",
        table
      ]);
    }
    return {
      order_id: inv.order_id ?? null,
      invoice_no: inv.invoice_no,
      invoice_date: inv.invoice_date,
      order_no: inv.order_no,
      cancelled: inv.cancelled,
      pos_code: inv.pos_code,
      value: sum.value,
      buyer_gstin: inv.buyer_gstin ?? null,
      gstr1_table: table,
      ...sum.heads
    };
  });

  const noteRows = notes.map(cn => {
    const who = cn.supplier ?? current;
    const lines = cn.lines.map(l => ({ line_total: l.amount, gst_rate_pct: l.gst_rate_pct }));
    const sum = summaryHeads(lines, 1, who, cn.pos_code);
    const table = creditNoteTable(who, cn.buyer_gstin);
    add(credit, sum.heads);
    for (const r of sum.perRate) {
      const heads = { taxable: r.taxable, cgst: r.cgst, sgst: r.sgst, igst: r.igst };
      if (table === "9B (registered)") {
        cdnr.push({
          buyer_gstin: cn.buyer_gstin!,
          credit_note_no: cn.credit_note_no,
          credit_note_date: cn.credit_note_date,
          invoice_no: cn.invoice_no,
          value: sum.value,
          pos_code: cn.pos_code,
          rate: r.rate,
          ...heads
        });
        continue;
      }
      const key = `${cn.pos_code ?? ""}|${r.rate}`;
      const row = creditPlaceRate.get(key) ?? { pos_code: cn.pos_code, rate: r.rate, ...zero() };
      add(row, r);
      creditPlaceRate.set(key, row);
      add(b2cNet, { taxable: -heads.taxable, cgst: -heads.cgst, sgst: -heads.sgst, igst: -heads.igst });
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
        l.amount,
        cn.buyer_gstin ?? "",
        table
      ]);
    }
    return {
      id: cn.id ?? null,
      order_id: cn.order_id ?? null,
      order_no: cn.order_no ?? null,
      credit_note_no: cn.credit_note_no,
      credit_note_date: cn.credit_note_date,
      invoice_no: cn.invoice_no,
      pos_code: cn.pos_code,
      value: sum.value,
      buyer_gstin: cn.buyer_gstin ?? null,
      gstr1_table: table,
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
    b2b,
    b2cl,
    cdnr,
    hsn: [...hsn.values()].sort((a, b) => (a.hsn ?? "").localeCompare(b.hsn ?? "") || a.rate - b.rate),
    totals,
    net,
    b2cNet,
    documents: {
      invoices: run(invoices.map(i => i.invoice_no), invoices.filter(i => i.cancelled).length),
      creditNotes: run(notes.map(n => n.credit_note_no), 0)
    },
    csvRows
  };
}

export const STATEMENT_LINE_HEADER = [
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
  "Value",
  "Buyer GSTIN",
  "GSTR-1 table"
];

/** One row per invoice / credit note line, for a spreadsheet (lib/csv: quoted, BOM for Excel). */
export function statementCsv(s: GstStatement): string {
  return toCsv(STATEMENT_LINE_HEADER, s.csvRows);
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

/** What the workbook's summary sheet says about who and when. */
export type StatementMeta = {
  sellerName: string | null;
  sellerGstin: string | null;
  operatorGstin: string | null;
  monthLabel: string;
  financialYear: string;
  tcs: { parcels: number; taxable: number; tcs: number };
};

/**
 * The statement as an Excel workbook: a summary, then one sheet per GSTR-1
 * table in the order the return asks for them, then every line (the CSV). Each
 * table sheet is there even when empty, so a CA always finds the same layout.
 */
export function statementWorkbook(s: GstStatement, meta: StatementMeta): XlsxSheet[] {
  const pos = (code: string | null) => (code ? posLabel(code) : "Unknown");
  const heads = (h: Heads) => [h.taxable, h.cgst, h.sgst, h.igst];

  // Table 7 is reported net: consumer credit notes come off their place and rate.
  const t7 = new Map<string, { pos_code: string | null; rate: number; inv: Heads; cn: Heads }>();
  const slot = (r: PlaceRateRow) => {
    const key = `${r.pos_code ?? ""}|${r.rate}`;
    const row = t7.get(key) ?? { pos_code: r.pos_code, rate: r.rate, inv: zero(), cn: zero() };
    t7.set(key, row);
    return row;
  };
  for (const r of s.byPlaceAndRate) add(slot(r).inv, r);
  for (const r of s.creditByPlaceAndRate) add(slot(r).cn, r);
  const t7Rows = [...t7.values()]
    .sort((a, b) => (a.pos_code ?? "").localeCompare(b.pos_code ?? "") || a.rate - b.rate)
    .map(r => {
      const net = zero();
      add(net, r.inv);
      add(net, { taxable: -r.cn.taxable, cgst: -r.cn.cgst, sgst: -r.cn.sgst, igst: -r.cn.igst });
      return [pos(r.pos_code), r.rate, ...heads(r.inv), ...heads(r.cn), ...heads(net)];
    });

  const gst = (h: Heads) => round2(h.cgst + h.sgst + h.igst);
  return [
    {
      name: "Summary",
      rows: [
        ["GST statement", meta.monthLabel],
        ["Seller", meta.sellerName ?? ""],
        ["Seller GSTIN", meta.sellerGstin ?? "Not registered under GST"],
        ["Tweekart's GSTIN (Table 14)", meta.operatorGstin ?? "Not available yet"],
        ["Financial year", meta.financialYear],
        [],
        ["Invoices issued", s.invoices.filter(i => !i.cancelled).length],
        ["Invoices cancelled", s.invoices.filter(i => i.cancelled).length],
        ["Credit notes", s.creditNotes.length],
        ["Taxable value (all invoices)", s.totals.taxable],
        ["GST (all invoices)", gst(s.totals)],
        [],
        ["Table 14 — net taxable value", s.net.taxable],
        ["Table 14 — CGST", s.net.cgst],
        ["Table 14 — SGST", s.net.sgst],
        ["Table 14 — IGST", s.net.igst],
        ["Table 7 — net taxable value", s.b2cNet.taxable],
        ["Table 4 — B2B invoices", new Set(s.b2b.map(r => r.invoice_no)).size],
        ["Table 5 — B2C large invoices", new Set(s.b2cl.map(r => r.invoice_no)).size],
        ["Table 9B — credit notes to registered buyers", new Set(s.cdnr.map(r => r.credit_note_no)).size],
        [],
        ["Parcels delivered this month", meta.tcs.parcels],
        ["TCS taxable value", meta.tcs.taxable],
        ["TCS withheld", meta.tcs.tcs],
        [],
        ["Figures are as your invoices print them; the HSN sheet and Lines are per line, to the paisa."]
      ]
    },
    {
      name: "Table 7 B2C",
      header: true,
      rows: [
        [
          "Place of supply",
          "Rate %",
          "Taxable",
          "CGST",
          "SGST",
          "IGST",
          "Credit notes taxable",
          "Credit notes CGST",
          "Credit notes SGST",
          "Credit notes IGST",
          "Net taxable",
          "Net CGST",
          "Net SGST",
          "Net IGST"
        ],
        ...t7Rows
      ]
    },
    {
      name: "Table 4 B2B",
      header: true,
      rows: [
        ["Buyer GSTIN", "Invoice number", "Invoice date", "Order", "Invoice value", "Place of supply", "Rate %", "Taxable", "CGST", "SGST", "IGST"],
        ...s.b2b.map(r => [r.buyer_gstin, r.invoice_no, r.invoice_date, r.order_no, r.value, pos(r.pos_code), r.rate, ...heads(r)])
      ]
    },
    {
      name: "Table 5 B2C large",
      header: true,
      rows: [
        ["Invoice number", "Invoice date", "Order", "Invoice value", "Place of supply", "Rate %", "Taxable", "IGST"],
        ...s.b2cl.map(r => [r.invoice_no, r.invoice_date, r.order_no, r.value, pos(r.pos_code), r.rate, r.taxable, r.igst])
      ]
    },
    {
      name: "Table 9B registered CN",
      header: true,
      rows: [
        ["Buyer GSTIN", "Credit note number", "Credit note date", "Against invoice", "Note value", "Place of supply", "Rate %", "Taxable", "CGST", "SGST", "IGST"],
        ...s.cdnr.map(r => [r.buyer_gstin, r.credit_note_no, r.credit_note_date, r.invoice_no ?? "", r.value, pos(r.pos_code), r.rate, ...heads(r)])
      ]
    },
    {
      name: "Table 12 HSN",
      header: true,
      rows: [["HSN", "Rate %", "Qty", "Taxable", "CGST", "SGST", "IGST"], ...s.hsn.map(r => [r.hsn ?? "", r.rate, r.qty, ...heads(r)])]
    },
    {
      name: "Table 13 documents",
      header: true,
      rows: [
        ["Document", "From", "To", "Total", "Cancelled", "Net issued"],
        [
          "Invoices",
          s.documents.invoices.from ?? "",
          s.documents.invoices.to ?? "",
          s.documents.invoices.total,
          s.documents.invoices.cancelled,
          s.documents.invoices.total - s.documents.invoices.cancelled
        ],
        ...(s.documents.creditNotes.total
          ? [["Credit notes", s.documents.creditNotes.from ?? "", s.documents.creditNotes.to ?? "", s.documents.creditNotes.total, 0, s.documents.creditNotes.total]]
          : [])
      ]
    },
    { name: "Lines", header: true, rows: [STATEMENT_LINE_HEADER, ...s.csvRows] }
  ];
}
