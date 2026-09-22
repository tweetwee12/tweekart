/**
 * The four data sheets of the GST portal's GSTR-8 Offline Utility (v7.7),
 * as rows rather than spreadsheet cells.
 *
 * Field order follows the workbook's own column order so a row here reads like
 * a row there, and so the JSON generator can be checked against it column by
 * column. Column letters are named in the comments for exactly that reason.
 *
 * No "server-only": the grid validates as you type, the way the utility does
 * on Validate Sheet, so these rules have to run in the browser too.
 */

/** Add or Delete — the workbook's Action column, and the JSON `flag`. */
export type Gstr8Action = "Add" | "Delete";

/** Table 3 — supplies through the operator by REGISTERED suppliers. Cols B–M. */
export type TcsRow = {
  gstin: string;          // B  GSTIN of supplier *
  trade_name: string;     // C  Trade name / Legal name
  pos: string;            // D  POS *            (state code, "19")
  sup_reg: string;        // E  Gross value of supplies to registered persons
  ret_reg: string;        // F  Value of supplies returned by registered persons
  sup_unreg: string;      // G  Gross value of supplies to unregistered persons
  ret_unreg: string;      // H  Value of supplies returned by unregistered persons
  net: string;            // I  Net amount liable for TCS *
  igst: string;           // J  Integrated tax
  cgst: string;           // K  Central tax
  sgst: string;           // L  State/UT tax
  action: Gstr8Action;    // M  Action *
};

/** Table 3.1 — supplies by UNREGISTERED suppliers. Cols B–G. No tax columns. */
export type UnrdRow = {
  enrolment_no: string;   // B  Enrolment no. of supplier *
  name: string;           // C  Name of supplier
  sup: string;            // D  Gross value of supplies
  ret: string;            // E  Value of supplies returned
  net: string;            // F  Net value of supplies *
  action: Gstr8Action;    // G  Action *
};

/** Table 4 — amendments to Table 3. Cols B–R. */
export type AmendRow = {
  o_year: string;         // B  Year *   (original)
  o_month: string;        // C  Month *  (original)
  o_gstin: string;        // D  GSTIN of supplier *  (original)
  o_trade_name: string;   // E  Trade name / Legal name (original)
  o_pos: string;          // F  POS *    (original)
  gstin: string;          // G  GSTIN of supplier *  (revised)
  trade_name: string;     // H  Trade name / Legal name (revised)
  pos: string;            // I  POS *    (revised)
  sup_reg: string;        // J
  ret_reg: string;        // K
  sup_unreg: string;      // L
  ret_unreg: string;      // M
  net: string;            // N  Net amount liable for TCS *
  igst: string;           // O
  cgst: string;           // P
  sgst: string;           // Q
  action: Gstr8Action;    // R  Action *
};

/** Table 4.1 — amendments to Table 3.1. Cols B–K. */
export type AmendUnrdRow = {
  o_year: string;         // B
  o_month: string;        // C
  o_enrolment_no: string; // D
  o_name: string;         // E
  enrolment_no: string;   // F  (revised)
  name: string;           // G  (revised)
  sup: string;            // H
  ret: string;            // I
  net: string;            // J  Net value of supplies *
  action: Gstr8Action;    // K
};

export type Gstr8SheetKey = "tcs" | "unrd" | "amend" | "amendUnrd";

export type Gstr8Draft = {
  /** The operator's own GSTIN — the workbook's Home sheet. */
  gstin: string;
  /** Financial year, "2026-27". */
  fy: string;
  /** Tax period month name, as the Home dropdown offers it. */
  month: string;
  tcs: TcsRow[];
  unrd: UnrdRow[];
  amend: AmendRow[];
  amendUnrd: AmendUnrdRow[];
};

export const EMPTY_TCS: TcsRow = {
  gstin: "", trade_name: "", pos: "", sup_reg: "", ret_reg: "",
  sup_unreg: "", ret_unreg: "", net: "", igst: "", cgst: "", sgst: "", action: "Add"
};

export const EMPTY_UNRD: UnrdRow = {
  enrolment_no: "", name: "", sup: "", ret: "", net: "", action: "Add"
};

export const EMPTY_AMEND: AmendRow = {
  o_year: "", o_month: "", o_gstin: "", o_trade_name: "", o_pos: "",
  gstin: "", trade_name: "", pos: "", sup_reg: "", ret_reg: "", sup_unreg: "",
  ret_unreg: "", net: "", igst: "", cgst: "", sgst: "", action: "Add"
};

export const EMPTY_AMEND_UNRD: AmendUnrdRow = {
  o_year: "", o_month: "", o_enrolment_no: "", o_name: "",
  enrolment_no: "", name: "", sup: "", ret: "", net: "", action: "Add"
};

export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
] as const;

/** Financial years the workbook's Home dropdown offers (Master sheet col D). */
export const FINANCIAL_YEARS = [
  "2018-19", "2019-20", "2020-21", "2021-22", "2022-23",
  "2023-24", "2024-25", "2025-26", "2026-27"
] as const;

export function emptyDraft(gstin = "", fy = "2026-27", month = "September"): Gstr8Draft {
  return { gstin, fy, month, tcs: [], unrd: [], amend: [], amendUnrd: [] };
}
