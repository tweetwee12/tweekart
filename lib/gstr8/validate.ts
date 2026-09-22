import { stateCodeFromGstin } from "@/lib/gst-state-codes";
import { tcsRateForPeriod } from "@/lib/tcs";
import {
  MONTHS,
  type AmendRow,
  type AmendUnrdRow,
  type Gstr8Draft,
  type Gstr8SheetKey,
  type TcsRow,
  type UnrdRow
} from "./types";

/**
 * The GSTR-8 offline utility's validation rules, reimplemented.
 *
 * Every message below is the wording the utility's own macro uses, read out of
 * `xl/vbaProject.bin` in v7.7, so an error here reads the same as an error
 * there and can be looked up in the same places. Where a rule needed a
 * threshold the VBA held as a constant, the constant is named in a comment.
 *
 * Runs in the browser as well as on the server: the grid marks cells as you
 * type, and the API re-runs the whole thing before writing a draft or
 * generating JSON, because a client-side check is a convenience and never the
 * gate.
 */

// 2-digit state code, 10-char PAN, entity number, 'Z', checksum.
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
/** Amounts: up to 13 digits with 2 decimals, per "Invalid Amount." */
const MAX_AMOUNT = 9999999999999.99;

export type CellError = { row: number; field: string; message: string };

export type SheetValidation = {
  sheet: Gstr8SheetKey;
  errors: CellError[];
};

export type DraftValidation = {
  /** Home-sheet problems, which block every sheet. */
  header: string[];
  sheets: SheetValidation[];
  errorCount: number;
};

const num = (v: string): number => {
  const n = Number(String(v ?? "").trim().replace(/,/g, ""));
  return Number.isFinite(n) ? n : NaN;
};
const blank = (v: string) => String(v ?? "").trim().length === 0;

/** Shared amount check: present, numeric, in range, at most 2 decimals. */
function amountErrors(value: string, field: string, row: number, required = false): CellError[] {
  const out: CellError[] = [];
  if (blank(value)) {
    if (required) out.push({ row, field, message: "Mandatory field cannot be left blank" });
    return out;
  }
  const n = num(value);
  if (Number.isNaN(n)) {
    out.push({ row, field, message: "Invalid Amount. Amount should be maximum 13 digits with 2 decimal places." });
    return out;
  }
  if (Math.abs(n) > MAX_AMOUNT) {
    out.push({ row, field, message: `Amount should not be greater than ${MAX_AMOUNT}` });
  }
  if (/\.\d{3,}$/.test(String(value).trim())) {
    out.push({ row, field, message: "Amount should not have more than 2 decimal places." });
  }
  return out;
}

/**
 * Tax-head rules shared by Table 3 and Table 4.
 *
 * Four separate refusals in the utility, kept separate here so a row that
 * breaks two says both:
 *   "One of either Integrated Tax or CGST/SGST applicable"
 *   "CGST and SGST amount should be equal"
 *   "Tax amounts are not applicable, when Net Amount eligible for TCS is zero or negative"
 *   "Total tax value must be between 0.5% to 1% of net amount liable for TCS"
 */
function taxErrors(
  r: { net: string; igst: string; cgst: string; sgst: string; pos: string },
  row: number,
  collectorState: string | null
): CellError[] {
  const out: CellError[] = [];
  const net = num(r.net);
  const igst = blank(r.igst) ? 0 : num(r.igst);
  const cgst = blank(r.cgst) ? 0 : num(r.cgst);
  const sgst = blank(r.sgst) ? 0 : num(r.sgst);
  if ([net, igst, cgst, sgst].some(Number.isNaN)) return out; // amountErrors already said so

  const hasIgst = igst > 0;
  const hasState = cgst > 0 || sgst > 0;

  if (hasIgst && hasState) {
    out.push({ row, field: "igst", message: "One of either Integrated Tax or CGST/SGST applicable" });
  }
  if (cgst !== sgst) {
    out.push({ row, field: "cgst", message: "CGST and SGST amount should be equal" });
  }
  if (net <= 0 && (hasIgst || hasState)) {
    out.push({
      row,
      field: "net",
      message: "Tax amounts are not applicable, when Net Amount eligible for TCS is zero or negative"
    });
  }
  // The 0.5%–1% band (Master sheet holds 0.005 and 0.01). The VBA allows a
  // -0.01 rounding tolerance, mirrored here so a legitimately rounded row is
  // not marked wrong.
  if (net > 0) {
    const total = igst + cgst + sgst;
    if (total > 0) {
      const lo = net * 0.005 - 0.01;
      const hi = net * 0.01 + 0.01;
      if (total < lo || total > hi) {
        out.push({
          row,
          field: "igst",
          message: "Total tax value must be between 0.5% to 1% of net amount liable for TCS"
        });
      }
    }
  }
  // Intra-state is only available when the supply lands in the operator's own
  // state. The utility words this as the supplier's state code; it is the same
  // comparison, since POS drives the head.
  if (hasState && collectorState && r.pos && r.pos !== collectorState) {
    out.push({
      row,
      field: "cgst",
      message: "Supplier State Code should be same as Tax collector State Code in Home sheet"
    });
  }
  return out;
}

/** Net must equal supplies minus returns — the column is auto-calculated there. */
function netErrors(net: string, parts: number[], row: number): CellError[] {
  if (blank(net)) return [{ row, field: "net", message: "Mandatory field cannot be left blank" }];
  const n = num(net);
  if (Number.isNaN(n) || parts.some(Number.isNaN)) return [];
  const expected = Math.round((parts[0] - parts[1] + (parts[2] ?? 0) - (parts[3] ?? 0)) * 100) / 100;
  if (Math.abs(n - expected) > 0.01) {
    return [{ row, field: "net", message: `Net should be ${expected.toFixed(2)} (supplies less returns)` }];
  }
  return [];
}

export function validateDraft(draft: Gstr8Draft): DraftValidation {
  const header: string[] = [];
  const g = draft.gstin.trim().toUpperCase();
  if (!g) header.push("Enter the operator's GSTIN on the Home sheet.");
  else if (!GSTIN_RE.test(g)) header.push("Invalid GSTIN in Home page");
  if (!draft.fy) header.push("Select a financial year.");
  if (!draft.month) header.push("Select a tax period.");

  const collectorState = stateCodeFromGstin(g);
  const monthIndex = MONTHS.indexOf(draft.month as (typeof MONTHS)[number]);
  const homeYear = periodYear(draft.fy, monthIndex);
  const rate = monthIndex >= 0 && homeYear ? tcsRateForPeriod(homeYear, monthIndex + 1).rate : 0.005;
  void rate; // band is checked as a range; the exact period rate is informational

  const sheets: SheetValidation[] = [
    { sheet: "tcs", errors: validateTcs(draft.tcs, collectorState) },
    { sheet: "unrd", errors: validateUnrd(draft.unrd) },
    { sheet: "amend", errors: validateAmend(draft.amend, collectorState, homeYear, monthIndex) },
    { sheet: "amendUnrd", errors: validateAmendUnrd(draft.amendUnrd, homeYear, monthIndex) }
  ];

  return { header, sheets, errorCount: sheets.reduce((n, s) => n + s.errors.length, 0) + header.length };
}

function validateTcs(rows: TcsRow[], collectorState: string | null): CellError[] {
  const out: CellError[] = [];
  const seen = new Map<string, number>();

  rows.forEach((r, i) => {
    const gstin = r.gstin.trim().toUpperCase();
    if (blank(gstin)) out.push({ row: i, field: "gstin", message: "Mandatory field cannot be left blank" });
    else if (!GSTIN_RE.test(gstin)) out.push({ row: i, field: "gstin", message: "Invalid GSTIN" });
    if (blank(r.pos)) out.push({ row: i, field: "pos", message: "Mandatory field cannot be left blank" });

    out.push(...amountErrors(r.sup_reg, "sup_reg", i));
    out.push(...amountErrors(r.ret_reg, "ret_reg", i));
    out.push(...amountErrors(r.sup_unreg, "sup_unreg", i));
    out.push(...amountErrors(r.ret_unreg, "ret_unreg", i));
    out.push(...amountErrors(r.igst, "igst", i));
    out.push(...amountErrors(r.cgst, "cgst", i));
    out.push(...amountErrors(r.sgst, "sgst", i));
    out.push(
      ...netErrors(r.net, [num(r.sup_reg || "0"), num(r.ret_reg || "0"), num(r.sup_unreg || "0"), num(r.ret_unreg || "0")], i)
    );
    out.push(...taxErrors(r, i, collectorState));

    // "POS for same GSTIN cannot be repeated in a tax-period"
    if (gstin && r.pos) {
      const key = `${gstin}|${r.pos}`;
      if (seen.has(key)) {
        out.push({ row: i, field: "pos", message: "POS for same GSTIN cannot be repeated in a tax-period" });
      } else seen.set(key, i);
    }
  });
  return out;
}

function validateUnrd(rows: UnrdRow[]): CellError[] {
  const out: CellError[] = [];
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    const eid = r.enrolment_no.trim().toUpperCase();
    if (blank(eid)) out.push({ row: i, field: "enrolment_no", message: "Mandatory field cannot be left blank" });
    out.push(...amountErrors(r.sup, "sup", i));
    out.push(...amountErrors(r.ret, "ret", i));
    out.push(...netErrors(r.net, [num(r.sup || "0"), num(r.ret || "0")], i));
    if (eid) {
      if (seen.has(eid)) out.push({ row: i, field: "enrolment_no", message: "Duplicate Enrolment no. found" });
      seen.add(eid);
    }
  });
  return out;
}

function validateAmend(
  rows: AmendRow[],
  collectorState: string | null,
  homeYear: number | null,
  homeMonthIndex: number
): CellError[] {
  const out: CellError[] = [];
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    const o = r.o_gstin.trim().toUpperCase();
    const g = r.gstin.trim().toUpperCase();
    if (blank(r.o_year)) out.push({ row: i, field: "o_year", message: "Mandatory field cannot be left blank" });
    if (blank(r.o_month)) out.push({ row: i, field: "o_month", message: "Mandatory field cannot be left blank" });
    if (blank(o)) out.push({ row: i, field: "o_gstin", message: "Mandatory field cannot be left blank" });
    else if (!GSTIN_RE.test(o)) out.push({ row: i, field: "o_gstin", message: "Invalid GSTIN" });
    if (blank(g)) out.push({ row: i, field: "gstin", message: "Mandatory field cannot be left blank" });
    else if (!GSTIN_RE.test(g)) out.push({ row: i, field: "gstin", message: "Invalid GSTIN" });
    if (blank(r.o_pos)) out.push({ row: i, field: "o_pos", message: "Mandatory field cannot be left blank" });
    if (blank(r.pos)) out.push({ row: i, field: "pos", message: "Mandatory field cannot be left blank" });

    out.push(...amountErrors(r.sup_reg, "sup_reg", i));
    out.push(...amountErrors(r.ret_reg, "ret_reg", i));
    out.push(...amountErrors(r.sup_unreg, "sup_unreg", i));
    out.push(...amountErrors(r.ret_unreg, "ret_unreg", i));
    out.push(...amountErrors(r.igst, "igst", i));
    out.push(...amountErrors(r.cgst, "cgst", i));
    out.push(...amountErrors(r.sgst, "sgst", i));
    out.push(
      ...netErrors(r.net, [num(r.sup_reg || "0"), num(r.ret_reg || "0"), num(r.sup_unreg || "0"), num(r.ret_unreg || "0")], i)
    );
    out.push(...taxErrors(r, i, collectorState));

    if (!periodIsEarlier(r.o_year, r.o_month, homeYear, homeMonthIndex)) {
      out.push({
        row: i,
        field: "o_month",
        message: "Month and Year in Amend Sheet should be lesser than in Home Sheet"
      });
    }
    // "Duplicate Combination of month, year and GSTIN found" — keyed on the
    // ORIGINAL row, which is what an amendment points at.
    if (o && r.o_pos) {
      const key = `${r.o_year}|${r.o_month}|${o}|${r.o_pos}`;
      if (seen.has(key)) {
        out.push({ row: i, field: "o_gstin", message: "Duplicate Combination of month , year and GSTIN found" });
      }
      seen.add(key);
    }
  });
  return out;
}

function validateAmendUnrd(rows: AmendUnrdRow[], homeYear: number | null, homeMonthIndex: number): CellError[] {
  const out: CellError[] = [];
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    if (blank(r.o_year)) out.push({ row: i, field: "o_year", message: "Mandatory field cannot be left blank" });
    if (blank(r.o_month)) out.push({ row: i, field: "o_month", message: "Mandatory field cannot be left blank" });
    if (blank(r.o_enrolment_no)) out.push({ row: i, field: "o_enrolment_no", message: "Mandatory field cannot be left blank" });
    if (blank(r.enrolment_no)) out.push({ row: i, field: "enrolment_no", message: "Mandatory field cannot be left blank" });
    out.push(...amountErrors(r.sup, "sup", i));
    out.push(...amountErrors(r.ret, "ret", i));
    out.push(...netErrors(r.net, [num(r.sup || "0"), num(r.ret || "0")], i));
    if (!periodIsEarlier(r.o_year, r.o_month, homeYear, homeMonthIndex)) {
      out.push({
        row: i,
        field: "o_month",
        message: "Month and/or Year in Amend-UNRD Sheet should be lesser than in Home Sheet"
      });
    }
    const key = `${r.o_year}|${r.o_month}|${r.o_enrolment_no.trim().toUpperCase()}`;
    if (r.o_enrolment_no.trim()) {
      if (seen.has(key)) {
        out.push({
          row: i,
          field: "o_enrolment_no",
          message: "Duplicate combination of month, year and enrolment no. found"
        });
      }
      seen.add(key);
    }
  });
  return out;
}

/** Calendar year a month falls in, given an Indian financial year "2026-27". */
export function periodYear(fy: string, monthIndex: number): number | null {
  const m = /^(\d{4})-(\d{2})$/.exec(fy ?? "");
  if (!m || monthIndex < 0) return null;
  const start = Number(m[1]);
  // April–December sit in the first calendar year, January–March in the next.
  return monthIndex >= 3 ? start : start + 1;
}

function periodIsEarlier(year: string, month: string, homeYear: number | null, homeMonthIndex: number): boolean {
  if (blank(year) || blank(month) || homeYear == null || homeMonthIndex < 0) return true; // reported elsewhere
  const mi = MONTHS.indexOf(month as (typeof MONTHS)[number]);
  const y = periodYear(year, mi);
  if (mi < 0 || y == null) return true;
  return y < homeYear || (y === homeYear && mi < homeMonthIndex);
}

/** Errors for one sheet, indexed by "row:field" for quick cell lookup. */
export function errorIndex(errors: CellError[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const e of errors) {
    const key = `${e.row}:${e.field}`;
    map.set(key, [...(map.get(key) ?? []), e.message]);
  }
  return map;
}
