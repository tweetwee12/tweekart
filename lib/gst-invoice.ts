/**
 * The pure rules behind a seller's GST documents — tax invoice, bill of supply,
 * credit note, e-way bill and the monthly GST statement (migration 106).
 *
 * Kept free of I/O (and of "server-only") so they can be tested directly and
 * shared with client components.
 */

import { posLabel, stateCodeFromGstin, stateCodeFromName, stateNameFromCode } from "./gst-state-codes";
import { gstByRate } from "./pricing";

/**
 * How the GST inside an amount is charged: CGST + SGST when the seller and the
 * place of supply are in the same state, IGST when they are not (IGST Act s.10:
 * for goods that move, the place of supply is where the movement ends — the
 * delivery address).
 *
 * `unknown` when either state cannot be told. The caller shows the GST as one
 * figure then, rather than guess a head — tax under the wrong head is paid
 * again under the right one, not moved across.
 */
export type TaxHeads =
  | { kind: "intra"; cgst: number; sgst: number; igst: 0 }
  | { kind: "inter"; cgst: 0; sgst: 0; igst: number }
  | { kind: "unknown"; cgst: 0; sgst: 0; igst: 0 };

/** Two decimals, the way the GST portal takes tax amounts. */
export const round2 = (n: number) => Math.round(n * 100) / 100;

export function taxHeads(gst: number, supplierState: string | null, posState: string | null): TaxHeads {
  if (!supplierState || !posState) return { kind: "unknown", cgst: 0, sgst: 0, igst: 0 };
  if (supplierState !== posState) return { kind: "inter", cgst: 0, sgst: 0, igst: round2(gst) };
  // Both halves from the same figure so CGST always equals SGST (the portal
  // checks), and together they are exactly the GST.
  const half = round2(gst / 2);
  return { kind: "intra", cgst: half, sgst: round2(gst - half), igst: 0 };
}

export type TaxRow = { rate: number; taxable: number; gst: number; cgst: number; sgst: number; igst: number };
export type TaxSummary = {
  kind: TaxHeads["kind"];
  rows: TaxRow[];
  taxable: number;
  gst: number;
  cgst: number;
  sgst: number;
  igst: number;
};

/**
 * The GST inside one seller's GST-inclusive lines, per rate, after their share
 * of the coupon (`discountFactor`, as the order total applies it), split into
 * the heads it is charged under. Each rate is rounded once (gstByRate), and
 * its heads are split from that rounded figure, so the heads add up to it.
 */
export function taxSummary(
  lines: Array<{ line_total: number; gst_rate_pct?: number | string | null }>,
  discountFactor: number,
  supplierState: string | null,
  posState: string | null
): TaxSummary {
  const kind = taxHeads(0, supplierState, posState).kind;
  const rows = gstByRate(lines, discountFactor).map(r => {
    const h = taxHeads(r.gst, supplierState, posState);
    return { rate: r.rate, taxable: r.taxable, gst: r.gst, cgst: h.cgst, sgst: h.sgst, igst: h.igst };
  });
  const sum = (k: keyof TaxRow) => round2(rows.reduce((s, r) => s + r[k], 0));
  return { kind, rows, taxable: sum("taxable"), gst: sum("gst"), cgst: sum("cgst"), sgst: sum("sgst"), igst: sum("igst") };
}

/**
 * The supplier's state for GST: the state of its GSTIN when it has one, else
 * the state it ships from. Null when neither is recognisable.
 */
export function supplierStateCode(gstin: string | null | undefined, pickupState: string | null | undefined): string | null {
  return stateCodeFromGstin(gstin) ?? stateCodeFromName(pickupState ?? null);
}

/** "19-West Bengal" for an address state, or null when it cannot be matched. */
export function placeOfSupplyLabel(addressState: string | null | undefined): string | null {
  const code = stateCodeFromName(addressState ?? null);
  return code ? posLabel(code) : null;
}

/** India's financial year (April–March) for a calendar date, as "2026-27". */
export function financialYearLabel(isoDate: string): string {
  const [y, m] = isoDate.slice(0, 10).split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** Today's date in India, "YYYY-MM-DD". */
export function indiaDate(at: Date | string = new Date()): string {
  const d = typeof at === "string" ? new Date(at) : at;
  return new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/** "6 Nov 2026" for a "YYYY-MM-DD" date, without the timezone shifting it a day. */
export function documentDate(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC"
  });
}

/** ₹ with paise when there are any: "₹45.50", "₹1,200". */
export function inr2(n: number): string {
  const v = round2(n);
  return (
    "₹" +
    v.toLocaleString("en-IN", {
      minimumFractionDigits: Number.isInteger(v) ? 0 : 2,
      maximumFractionDigits: 2
    })
  );
}

/**
 * Rule 138 of the CGST Rules: goods worth more than ₹50,000 need an e-way bill
 * to move. The value is the consignment's, GST included. Some states set a
 * higher limit for moves inside the state; ₹50,000 is the one that holds
 * everywhere, so it is the one asked for.
 */
export const EWAY_BILL_THRESHOLD = 50_000;

export function ewayBillRequired(consignmentValue: number): boolean {
  return consignmentValue > EWAY_BILL_THRESHOLD;
}

/** An e-way bill number is 12 digits. Spaces a seller copies along are ignored. */
export function normalizeEwayBillNo(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/[\s-]/g, "");
  return /^\d{12}$/.test(digits) ? digits : null;
}

/**
 * A pickup address in another state than the seller's GSTIN needs a GST
 * registration in that state too (a GSTIN is per state). Null when the pickup
 * is fine: same state, no GSTIN to compare with, or a state we cannot read.
 */
export function pickupStateConflict(
  gstin: string | null | undefined,
  pickupState: string | null | undefined
): { gstinState: string; pickupState: string } | null {
  const reg = stateCodeFromGstin(gstin);
  const pick = stateCodeFromName(pickupState ?? null);
  if (!reg || !pick || reg === pick) return null;
  return { gstinState: stateNameFromCode(reg) ?? reg, pickupState: stateNameFromCode(pick) ?? pick };
}
