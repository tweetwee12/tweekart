import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { posLabel } from "@/lib/gst-state-codes";
import type { Gstr8Draft } from "@/lib/gstr8/types";
import type { MasterSupplier } from "./gstr8Suppliers";

/**
 * The GST portal's own GSTR-8 Offline Utility (v7.7 .xlsm), filled in.
 *
 * The CA downloads this from Admin → GSTR-8 utility, reviews or completes it,
 * and runs the workbook's own Validate and Generate JSON — so the official
 * file is used untouched: its macros (vbaProject.bin), buttons, dropdowns,
 * styles and Read Me are carried over byte for byte. Only cell values are
 * written, into the rows the workbook's own layout reserves for data:
 *
 *   Home                    B6 GSTIN · D6 financial year · E6 tax period
 *   3 TCS                   from row 6,  B–M
 *   3.1 UNRD                from row 6,  B–G
 *   4 Amend                 from row 7,  B–R
 *   4.1 Amend-UNRD          from row 7,  B–K
 *   Suppliers Master-RD     from row 5,  B S.no · C GSTIN · D legal name
 *   Suppliers Master-UNRD   from row 5,  B S.no · C enrolment no. · D name
 *
 * Values go in the way the workbook's dropdowns hold them (POS "19-West
 * Bengal", Action "Add"/"Delete", months by name), amounts as numbers. Text is
 * written as inline strings so the shared-string table is never touched.
 */

const TEMPLATE = path.join(process.cwd(), "lib/gstr8/template/GSTR_8_Offline_Utility_v7.7.xlsm");

/** Sheet XML files inside the template, by sheet name (xl/workbook.xml + rels). */
const SHEET = {
  home: "xl/worksheets/sheet2.xml",
  tcs: "xl/worksheets/sheet3.xml",
  unrd: "xl/worksheets/sheet4.xml",
  amend: "xl/worksheets/sheet5.xml",
  amendUnrd: "xl/worksheets/sheet6.xml",
  masterRd: "xl/worksheets/sheet7.xml",
  masterUnrd: "xl/worksheets/sheet8.xml"
} as const;

type Cell = string | number | null | undefined;
/** Column letter → value, for one spreadsheet row. */
type RowValues = Record<string, Cell>;

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** An amount typed as text becomes a number cell; anything else stays text. */
function amount(v: string | undefined): Cell {
  const s = (v ?? "").trim();
  if (!s) return null;
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : s;
}

function pos(code: string | undefined): Cell {
  const c = (code ?? "").trim();
  if (!c) return null;
  // Already in the dropdown's "19-West Bengal" form, or a bare code to convert.
  return /^\d{2}-/.test(c) ? c : posLabel(c);
}

function colIndex(col: string): number {
  let n = 0;
  for (const ch of col) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function cellXml(ref: string, style: string | null, v: Cell): string {
  const s = style ? ` s="${style}"` : "";
  if (v === null || v === undefined || v === "") return `<c r="${ref}"${s}/>`;
  if (typeof v === "number") return `<c r="${ref}"${s}><v>${v}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
}

/**
 * Write values into one row's XML, keeping each existing cell's style and the
 * row's own attributes; cells the row lacks are inserted in column order.
 */
function fillRow(rowXml: string, rowNum: number, values: RowValues): string {
  const open = rowXml.match(/^<row\b[^>]*?(\/?)>/)!;
  const selfClosing = open[1] === "/";
  const head = selfClosing ? open[0].replace(/\/>$/, ">") : open[0];
  const body = selfClosing ? "" : rowXml.slice(open[0].length, rowXml.lastIndexOf("</row>"));

  const cells = new Map<number, { ref: string; xml: string; style: string | null }>();
  for (const m of body.matchAll(/<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>[\s\S]*?<\/c>)/g)) {
    const style = (m[3].match(/\bs="(\d+)"/) ?? [])[1] ?? null;
    cells.set(colIndex(m[1]), { ref: `${m[1]}${m[2]}`, xml: m[0], style });
  }
  for (const [col, v] of Object.entries(values)) {
    const i = colIndex(col);
    const existing = cells.get(i);
    cells.set(i, { ref: `${col}${rowNum}`, xml: cellXml(`${col}${rowNum}`, existing?.style ?? null, v), style: existing?.style ?? null });
  }
  const ordered = [...cells.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c.xml).join("");
  return `${head}${ordered}</row>`;
}

/** Start of `<row r="n" …>` at or after `from`, or -1 (r="6" must not match r="60"). */
function findRow(xml: string, n: number, from: number): number {
  const needle = `<row r="${n}"`;
  let i = xml.indexOf(needle, from);
  while (i >= 0) {
    const next = xml[i + needle.length];
    if (next === " " || next === ">" || next === "/") return i;
    i = xml.indexOf(needle, i + 1);
  }
  return -1;
}

/** Fill consecutive rows from `startRow`; rows the template lacks are appended. */
function fillSheet(xml: string, startRow: number, rows: RowValues[], fixed: Record<number, RowValues> = {}): string {
  const all = new Map<number, RowValues>();
  rows.forEach((r, i) => all.set(startRow + i, r));
  for (const [n, r] of Object.entries(fixed)) all.set(Number(n), { ...(all.get(Number(n)) ?? {}), ...r });
  if (all.size === 0) return xml;

  // One forward pass: rows are written in ascending order, so each search
  // starts where the last one ended, and the 7 MB sheets are copied once.
  const parts: string[] = [];
  let cursor = 0;
  const missing: number[] = [];
  for (const [n, values] of [...all.entries()].sort((a, b) => a[0] - b[0])) {
    const start = findRow(xml, n, cursor);
    if (start < 0) {
      missing.push(n);
      continue;
    }
    const openEnd = xml.indexOf(">", start);
    const end = xml[openEnd - 1] === "/" ? openEnd + 1 : xml.indexOf("</row>", openEnd) + "</row>".length;
    parts.push(xml.slice(cursor, start), fillRow(xml.slice(start, end), n, values));
    cursor = end;
  }
  parts.push(xml.slice(cursor));
  let out = parts.join("");
  if (missing.length) {
    // Only past the template's last row (the sheets without pre-styled rows),
    // so appending at the end keeps rows in ascending order.
    const extra = missing.map(n => fillRow(`<row r="${n}">`, n, all.get(n)!)).join("");
    out = out.replace("</sheetData>", `${extra}</sheetData>`);
    const last = Math.max(...missing);
    out = out.replace(/<dimension ref="([A-Z]+\d+):([A-Z]+)(\d+)"\/>/, (full, a, col, r) =>
      Number(r) < last ? `<dimension ref="${a}:${col}${last}"/>` : full
    );
  }
  return out;
}

export type WorkbookInput = {
  draft: Gstr8Draft;
  suppliersRd: MasterSupplier[];
  suppliersUnrd: MasterSupplier[];
};

export async function buildGstr8Workbook(input: WorkbookInput): Promise<Uint8Array> {
  const { draft, suppliersRd, suppliersUnrd } = input;
  const files = unzipSync(new Uint8Array(await readFile(TEMPLATE)));
  const edit = (name: string, fn: (xml: string) => string) => {
    files[name] = strToU8(fn(strFromU8(files[name])));
  };

  edit(SHEET.home, xml => fillSheet(xml, 6, [], { 6: { B: draft.gstin || null, D: draft.fy, E: draft.month } }));

  edit(SHEET.tcs, xml =>
    fillSheet(
      xml,
      6,
      draft.tcs.map(r => ({
        B: r.gstin, C: r.trade_name, D: pos(r.pos),
        E: amount(r.sup_reg), F: amount(r.ret_reg), G: amount(r.sup_unreg), H: amount(r.ret_unreg),
        I: amount(r.net), J: amount(r.igst), K: amount(r.cgst), L: amount(r.sgst), M: r.action
      }))
    )
  );

  edit(SHEET.unrd, xml =>
    fillSheet(
      xml,
      6,
      draft.unrd.map(r => ({ B: r.enrolment_no, C: r.name, D: amount(r.sup), E: amount(r.ret), F: amount(r.net), G: r.action }))
    )
  );

  edit(SHEET.amend, xml =>
    fillSheet(
      xml,
      7,
      draft.amend.map(r => ({
        B: r.o_year, C: r.o_month, D: r.o_gstin, E: r.o_trade_name, F: pos(r.o_pos),
        G: r.gstin, H: r.trade_name, I: pos(r.pos),
        J: amount(r.sup_reg), K: amount(r.ret_reg), L: amount(r.sup_unreg), M: amount(r.ret_unreg),
        N: amount(r.net), O: amount(r.igst), P: amount(r.cgst), Q: amount(r.sgst), R: r.action
      }))
    )
  );

  edit(SHEET.amendUnrd, xml =>
    fillSheet(
      xml,
      7,
      draft.amendUnrd.map(r => ({
        B: r.o_year, C: r.o_month, D: r.o_enrolment_no, E: r.o_name,
        F: r.enrolment_no, G: r.name, H: amount(r.sup), I: amount(r.ret), J: amount(r.net), K: r.action
      }))
    )
  );

  // Action is left blank: the master's only choice is "Delete" — a blank row is an entry.
  edit(SHEET.masterRd, xml => fillSheet(xml, 5, suppliersRd.map((s, i) => ({ B: i + 1, C: s.identifier, D: s.name || null }))));
  edit(SHEET.masterUnrd, xml => fillSheet(xml, 5, suppliersUnrd.map((s, i) => ({ B: i + 1, C: s.identifier, D: s.name || null }))));

  // Store the macro binary, media and other already-compressed parts as they are.
  const zippable: Zippable = {};
  for (const [name, data] of Object.entries(files)) {
    zippable[name] = /\.(bin|png|gif|emf|jpe?g)$/i.test(name) ? [data, { level: 0 }] : [data, { level: 6 }];
  }
  return zipSync(zippable);
}
