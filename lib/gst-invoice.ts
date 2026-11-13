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
 * Checkout's GST line before the order exists, split into the heads the
 * sellers' invoices will charge it under. Prices include GST, so this is shown
 * for information and never added to the total.
 *
 * `total` is the whole-rupee GST the order will carry (order_recompute_tax
 * rounds once). It is shared across the heads in proportion to each line's
 * exact GST, the last head taking the remainder, so the heads add up to it
 * exactly. Each invoice still taxes its own lines to the paisa, so a head here
 * can differ from the invoices' by a few paise.
 */
export type CheckoutTaxSplit = {
  total: number;
  cgst: number;
  sgst: number;
  igst: number;
  /** GST whose head can't be told yet: no delivery state, or the seller's state is unknown. */
  unsplit: number;
  /** The one rate every GST-charging line carries; null when they differ or none charges GST. */
  rate_pct: number | null;
  /** Every line is from a seller who charges no GST (no GSTIN, or composition): a bill of supply. */
  no_gst: boolean;
};

export function checkoutTaxSplit(
  lines: Array<{ gst: number; rate_pct: number; supplier_state: string | null; charges_gst: boolean }>,
  posState: string | null,
  total: number
): CheckoutTaxSplit {
  const charging = lines.filter(l => l.charges_gst);
  const rates = new Set(charging.map(l => l.rate_pct));
  const rate_pct = rates.size === 1 ? [...rates][0] : null;
  const no_gst = lines.length > 0 && charging.length === 0;

  const exact = { inter: 0, unknown: 0, intra: 0 };
  for (const l of charging) {
    if (l.gst > 0) exact[taxHeads(0, l.supplier_state, posState).kind] += l.gst;
  }
  const exactTotal = exact.inter + exact.unknown + exact.intra;
  const shared = { inter: 0, unknown: 0, intra: 0 };
  if (total > 0 && exactTotal <= 0) {
    // GST with nothing to apportion it by (the rate lookup failed): one figure.
    shared.unknown = round2(total);
  } else if (total > 0) {
    const order = ["inter", "unknown", "intra"] as const;
    const last = [...order].reverse().find(k => exact[k] > 0);
    let given = 0;
    for (const k of order) {
      if (!(exact[k] > 0)) continue;
      shared[k] = k === last ? round2(total - given) : round2((total * exact[k]) / exactTotal);
      given += shared[k];
    }
  }
  const cgst = round2(shared.intra / 2);
  return {
    total: Math.max(0, total),
    cgst,
    sgst: round2(shared.intra - cgst),
    igst: shared.inter,
    unsplit: shared.unknown,
    rate_pct,
    no_gst
  };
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
