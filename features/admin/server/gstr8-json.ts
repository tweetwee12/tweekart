import "server-only";
import type { Gstr8Row, Gstr8Working } from "./gstr8";
import { collectorGstin } from "./gstr8";
import { MONTHS, type AmendRow, type AmendUnrdRow, type Gstr8Draft, type TcsRow, type UnrdRow } from "@/lib/gstr8/types";
import { periodYear } from "@/lib/gstr8/validate";

/**
 * The GSTR-8 upload payload — what the GST portal accepts in place of the
 * Excel offline utility.
 *
 * WHERE THIS SCHEMA CAME FROM, AND HOW SURE IT IS
 * The key names are read out of the offline utility's own JSON generator
 * (v7.7, `xl/vbaProject.bin`): the envelope is `{"gstin":…,"fp":…}` with the
 * amendment arrays under `tcsa` and `tcsa`'s unregistered twin `urda`, and each
 * Table 3 row is built as
 *   {"stin":…,"amt":…,"supR":…,"retsupR":…,"supU":…,"retsupU":…,
 *    "iamt":…,"camt":…,"samt":…,"flag":…}
 * with `flag` "A" to add and "D" to delete. Those names are stable and are
 * used verbatim below.
 *
 * What could NOT be read out of it is where `pos` sits. The VBA is compressed
 * and only fragments decompress cleanly; the row builders that survive read
 * columns from BEFORE release 7.4 inserted the POS field, so they are an older
 * code path. `pos` is included here as its own key on each row, which is what
 * the sheet layout and the portal's POS validation imply, but it is the one
 * part of this payload that has not been confirmed against the real generator.
 *
 * VERIFY IT IN ONE STEP, before filing anything from it: open the offline
 * utility, press "Open Downloaded GSTR8 JSON File" and select the file this
 * produces. If the rows land in the 3 TCS sheet with the right GSTINs, values
 * and POS, the schema is right. If the import is rejected or a column lands
 * empty, send me what it did and the mapping gets corrected.
 */

export type Gstr8JsonRow = {
  stin: string;
  pos: string;
  supR: number;
  retsupR: number;
  supU: number;
  retsupU: number;
  amt: number;
  iamt: number;
  camt: number;
  samt: number;
  flag: "A" | "D";
};

export type Gstr8Json = {
  gstin: string;
  /** Return period as MMYYYY, e.g. "092026". */
  fp: string;
  tcs?: Gstr8JsonRow[];
};

export type Gstr8Export =
  | { ok: true; filename: string; payload: Gstr8Json; included: number; excluded: number }
  | { ok: false; reason: "no_collector_gstin" | "no_filable_rows" };

/**
 * A row the portal would accept: identified, placed, not a duplicate, with
 * supplies or returns in it. Deliberately gated on `blockers`, not `issues` —
 * an unverified GSTIN is our concern, not the portal's, and excluding those
 * would file nothing.
 *
 * The net may be zero or negative: returns are reported in the month they
 * happen, so a seller can return more in a month than they sold. The utility
 * accepts such a row with no tax ("Tax amounts are not applicable, when Net
 * Amount eligible for TCS is zero or negative"); dropping it would leave the
 * returns unreported, and the seller's credit notes unmatched.
 */
export function isFilable(row: Gstr8Row): boolean {
  return row.blockers.length === 0 && !!row.gstin && !!row.pos_code && hasValue(row);
}

export function hasValue(row: Gstr8Row): boolean {
  return row.gross_registered + row.gross_unregistered + row.returns_registered + row.returns_unregistered > 0;
}

export function buildGstr8Json(working: Gstr8Working): Gstr8Export {
  const gstin = collectorGstin();
  // The envelope is keyed on the operator's own registration. Without it there
  // is nothing to file under, and the intra/inter split would be absent too.
  if (!gstin) return { ok: false, reason: "no_collector_gstin" };

  const filable = working.rows.filter(isFilable);
  if (filable.length === 0) return { ok: false, reason: "no_filable_rows" };

  const fp = `${String(working.month).padStart(2, "0")}${working.year}`;
  const payload: Gstr8Json = {
    gstin,
    fp,
    tcs: filable.map(r => ({
      stin: r.gstin!,
      pos: r.pos_code!,
      supR: money(r.gross_registered),
      retsupR: money(r.returns_registered),
      supU: money(r.gross_unregistered),
      retsupU: money(r.returns_unregistered),
      amt: money(r.net),
      iamt: money(r.igst),
      camt: money(r.cgst),
      samt: money(r.sgst),
      // Every row here is new. "D" is for withdrawing a row already uploaded,
      // which this export has no way to know about.
      flag: "A"
    }))
  };

  return {
    ok: true,
    // The portal's own naming, as the utility's error files use it.
    filename: `returns_${fp}_R8_${gstin}.json`,
    payload,
    included: filable.length,
    excluded: working.rows.length - filable.length
  };
}

/** Two decimals, as the utility writes them — never more, never a thousands separator. */
function money(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// --- The keyed draft (the rebuilt utility) --------------------------------

/**
 * The same payload, built from what a person keyed into /admin/gst/utility
 * rather than from orders.
 *
 * All four sheets, not just Table 3: `tcs`, the amendments under `tcsa`, the
 * unregistered supplies under `urda`, and their amendments. Those three array
 * names are read out of the utility's VBA (`,"tcsa":` and `,"urda":` appear
 * verbatim in its generator); the fourth, for amendments to unregistered
 * supplies, did not survive decompression and is written as `urdaa` — the one
 * name here that is a guess, and the reason the round-trip check in the module
 * header matters. An array with no rows is omitted, as the utility omits a
 * sheet left blank.
 */
export function buildDraftJson(draft: Gstr8Draft): Gstr8Export {
  const gstin = (draft.gstin || collectorGstin() || "").trim().toUpperCase();
  if (!gstin) return { ok: false, reason: "no_collector_gstin" };

  const monthIndex = MONTHS.indexOf(draft.month as (typeof MONTHS)[number]);
  const year = periodYear(draft.fy, monthIndex);
  if (monthIndex < 0 || year == null) return { ok: false, reason: "no_filable_rows" };

  const total = draft.tcs.length + draft.unrd.length + draft.amend.length + draft.amendUnrd.length;
  if (total === 0) return { ok: false, reason: "no_filable_rows" };

  const fp = `${String(monthIndex + 1).padStart(2, "0")}${year}`;
  const payload: Gstr8Json & Record<string, unknown> = { gstin, fp, tcs: draft.tcs.map(tcsRow) };

  if (draft.amend.length > 0) payload.tcsa = draft.amend.map(amendRow);
  if (draft.unrd.length > 0) payload.urda = draft.unrd.map(unrdRow);
  if (draft.amendUnrd.length > 0) payload.urdaa = draft.amendUnrd.map(amendUnrdRow);
  if (draft.tcs.length === 0) delete (payload as { tcs?: unknown }).tcs;

  return {
    ok: true,
    filename: `returns_${fp}_R8_${gstin}.json`,
    payload: payload as Gstr8Json,
    included: total,
    excluded: 0
  };
}

const n = (v: string): number => {
  const parsed = Number(String(v ?? "").trim().replace(/,/g, ""));
  return Number.isFinite(parsed) ? money(parsed) : 0;
};
const flagOf = (action: string): "A" | "D" => (action === "Delete" ? "D" : "A");

function tcsRow(r: TcsRow) {
  return {
    stin: r.gstin.trim().toUpperCase(),
    pos: r.pos,
    supR: n(r.sup_reg),
    retsupR: n(r.ret_reg),
    supU: n(r.sup_unreg),
    retsupU: n(r.ret_unreg),
    amt: n(r.net),
    iamt: n(r.igst),
    camt: n(r.cgst),
    samt: n(r.sgst),
    flag: flagOf(r.action)
  };
}

function amendRow(r: AmendRow) {
  const omonth = MONTHS.indexOf(r.o_month as (typeof MONTHS)[number]) + 1;
  const oyear = periodYear(r.o_year, omonth - 1);
  return {
    // The amended period, in the same MMYYYY shape as the envelope's `fp`.
    omon: `${String(omonth).padStart(2, "0")}${oyear ?? ""}`,
    ostin: r.o_gstin.trim().toUpperCase(),
    opos: r.o_pos,
    stin: r.gstin.trim().toUpperCase(),
    pos: r.pos,
    supR: n(r.sup_reg),
    retsupR: n(r.ret_reg),
    supU: n(r.sup_unreg),
    retsupU: n(r.ret_unreg),
    amt: n(r.net),
    iamt: n(r.igst),
    camt: n(r.cgst),
    samt: n(r.sgst),
    flag: flagOf(r.action)
  };
}

function unrdRow(r: UnrdRow) {
  return {
    etin: r.enrolment_no.trim().toUpperCase(),
    sup: n(r.sup),
    retsup: n(r.ret),
    amt: n(r.net),
    flag: flagOf(r.action)
  };
}

function amendUnrdRow(r: AmendUnrdRow) {
  const omonth = MONTHS.indexOf(r.o_month as (typeof MONTHS)[number]) + 1;
  const oyear = periodYear(r.o_year, omonth - 1);
  return {
    omon: `${String(omonth).padStart(2, "0")}${oyear ?? ""}`,
    oetin: r.o_enrolment_no.trim().toUpperCase(),
    etin: r.enrolment_no.trim().toUpperCase(),
    sup: n(r.sup),
    retsup: n(r.ret),
    amt: n(r.net),
    flag: flagOf(r.action)
  };
}
