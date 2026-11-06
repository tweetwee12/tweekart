"use client";
import { useCallback, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, Plus, Save, Trash2, Wand2 } from "lucide-react";
import {
  EMPTY_AMEND,
  EMPTY_AMEND_UNRD,
  EMPTY_TCS,
  EMPTY_UNRD,
  FINANCIAL_YEARS,
  MONTHS,
  type Gstr8Draft,
  type Gstr8SheetKey
} from "@/lib/gstr8/types";
import { errorIndex, validateDraft, type CellError } from "@/lib/gstr8/validate";
import { GST_STATES } from "@/lib/gst-state-codes";
import { Gstr8MasterSheet } from "./Gstr8MasterSheet";
import { Gstr8ReadMe } from "./Gstr8ReadMe";
import { Gstr8MasterData } from "./Gstr8MasterData";
import type { MasterSupplier } from "@/features/admin/server/gstr8Suppliers";

/**
 * The GST portal's GSTR-8 Offline Utility, rebuilt in the panel.
 *
 * Sheet for sheet and column for column with the .xlsm (v7.7): the four data
 * sheets, the Home sheet's GSTIN and period, its Validate / Generate JSON
 * actions, and its per-cell error marking. The point is that someone who files
 * with the workbook today can file with this instead and recognise everything.
 *
 * It validates as you type rather than only on Validate Sheet, because there is
 * no reason to make a person press a button to learn a cell is wrong. The
 * button stays because the workbook has it and because it is what people look
 * for. The same rules run again on the server before anything is saved or
 * exported — lib/gstr8/validate.ts is shared for exactly that reason.
 */

type ColumnSpec = {
  field: string;
  label: string;
  /** Spreadsheet column letter, so this reads like the workbook. */
  col: string;
  required?: boolean;
  kind?: "text" | "amount" | "pos" | "action" | "month" | "fy";
  width?: string;
};

const TCS_COLUMNS: ColumnSpec[] = [
  { field: "gstin", label: "GSTIN of supplier", col: "B", required: true, width: "w-40" },
  { field: "trade_name", label: "Trade / Legal name", col: "C", width: "w-44" },
  { field: "pos", label: "POS", col: "D", required: true, kind: "pos", width: "w-44" },
  { field: "sup_reg", label: "Gross — registered", col: "E", kind: "amount" },
  { field: "ret_reg", label: "Returns — registered", col: "F", kind: "amount" },
  { field: "sup_unreg", label: "Gross — unregistered", col: "G", kind: "amount" },
  { field: "ret_unreg", label: "Returns — unregistered", col: "H", kind: "amount" },
  { field: "net", label: "Net liable for TCS", col: "I", required: true, kind: "amount" },
  { field: "igst", label: "Integrated tax", col: "J", kind: "amount" },
  { field: "cgst", label: "Central tax", col: "K", kind: "amount" },
  { field: "sgst", label: "State/UT tax", col: "L", kind: "amount" },
  { field: "action", label: "Action", col: "M", required: true, kind: "action", width: "w-28" }
];

const UNRD_COLUMNS: ColumnSpec[] = [
  { field: "enrolment_no", label: "Enrolment no.", col: "B", required: true, width: "w-44" },
  { field: "name", label: "Name of supplier", col: "C", width: "w-48" },
  { field: "sup", label: "Gross value of supplies", col: "D", kind: "amount" },
  { field: "ret", label: "Value of supplies returned", col: "E", kind: "amount" },
  { field: "net", label: "Net value of supplies", col: "F", required: true, kind: "amount" },
  { field: "action", label: "Action", col: "G", required: true, kind: "action", width: "w-28" }
];

const AMEND_COLUMNS: ColumnSpec[] = [
  { field: "o_year", label: "Year", col: "B", required: true, kind: "fy", width: "w-28" },
  { field: "o_month", label: "Month", col: "C", required: true, kind: "month", width: "w-32" },
  { field: "o_gstin", label: "GSTIN (original)", col: "D", required: true, width: "w-40" },
  { field: "o_trade_name", label: "Name (original)", col: "E", width: "w-40" },
  { field: "o_pos", label: "POS (original)", col: "F", required: true, kind: "pos", width: "w-44" },
  { field: "gstin", label: "GSTIN (revised)", col: "G", required: true, width: "w-40" },
  { field: "trade_name", label: "Name (revised)", col: "H", width: "w-40" },
  { field: "pos", label: "POS (revised)", col: "I", required: true, kind: "pos", width: "w-44" },
  { field: "sup_reg", label: "Gross — registered", col: "J", kind: "amount" },
  { field: "ret_reg", label: "Returns — registered", col: "K", kind: "amount" },
  { field: "sup_unreg", label: "Gross — unregistered", col: "L", kind: "amount" },
  { field: "ret_unreg", label: "Returns — unregistered", col: "M", kind: "amount" },
  { field: "net", label: "Net liable for TCS", col: "N", required: true, kind: "amount" },
  { field: "igst", label: "Integrated tax", col: "O", kind: "amount" },
  { field: "cgst", label: "Central tax", col: "P", kind: "amount" },
  { field: "sgst", label: "State/UT tax", col: "Q", kind: "amount" },
  { field: "action", label: "Action", col: "R", required: true, kind: "action", width: "w-28" }
];

const AMEND_UNRD_COLUMNS: ColumnSpec[] = [
  { field: "o_year", label: "Year", col: "B", required: true, kind: "fy", width: "w-28" },
  { field: "o_month", label: "Month", col: "C", required: true, kind: "month", width: "w-32" },
  { field: "o_enrolment_no", label: "Enrolment no. (original)", col: "D", required: true, width: "w-44" },
  { field: "o_name", label: "Name (original)", col: "E", width: "w-40" },
  { field: "enrolment_no", label: "Enrolment no. (revised)", col: "F", required: true, width: "w-44" },
  { field: "name", label: "Name (revised)", col: "G", width: "w-40" },
  { field: "sup", label: "Gross value of supplies", col: "H", kind: "amount" },
  { field: "ret", label: "Value of supplies returned", col: "I", kind: "amount" },
  { field: "net", label: "Net value of supplies", col: "J", required: true, kind: "amount" },
  { field: "action", label: "Action", col: "K", required: true, kind: "action", width: "w-28" }
];

const SHEETS: { key: Gstr8SheetKey; label: string; columns: ColumnSpec[]; empty: Record<string, string> }[] = [
  { key: "tcs", label: "3 TCS", columns: TCS_COLUMNS, empty: EMPTY_TCS as unknown as Record<string, string> },
  { key: "unrd", label: "3.1 UNRD", columns: UNRD_COLUMNS, empty: EMPTY_UNRD as unknown as Record<string, string> },
  { key: "amend", label: "4 Amend", columns: AMEND_COLUMNS, empty: EMPTY_AMEND as unknown as Record<string, string> },
  {
    key: "amendUnrd",
    label: "4.1 Amend-UNRD",
    columns: AMEND_UNRD_COLUMNS,
    empty: EMPTY_AMEND_UNRD as unknown as Record<string, string>
  }
];

type RowBag = Record<string, string>;

/**
 * The tab strip, in the workbook's own sheet order: Read Me, the four data
 * sheets, the two supplier lists, then Master sheet.
 */
type TabKey = Gstr8SheetKey | "readMe" | "masterRd" | "masterUnrd" | "masterData";

export function Gstr8Utility({
  initialDraft,
  initialRd,
  initialUnrd
}: {
  initialDraft: Gstr8Draft;
  initialRd: MasterSupplier[];
  initialUnrd: MasterSupplier[];
}) {
  const [draft, setDraft] = useState<Gstr8Draft>(initialDraft);
  const [tab, setTab] = useState<TabKey>("tcs");
  // The master lists live here so an edit on their tab updates the pickers on
  // the data sheets without a reload.
  const [rd, setRd] = useState<MasterSupplier[]>(initialRd);
  const [unrd, setUnrd] = useState<MasterSupplier[]>(initialUnrd);
  // Anything that is not one of the four data sheets: Read Me, the two supplier
  // lists and Master sheet. Only the grid is withheld on these — the Home bar
  // stays, because the period and Save belong to the page rather than to one
  // sheet, and the workbook's own Home is a sheet only because a spreadsheet
  // has no other place to put it.
  const isReference = tab === "readMe" || tab === "masterRd" || tab === "masterUnrd" || tab === "masterData";
  const sheet: Gstr8SheetKey = isReference ? "tcs" : (tab as Gstr8SheetKey);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<null | "prefill" | "load">(null);
  const [note, setNote] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);

  const validation = useMemo(() => validateDraft(draft), [draft]);
  const active = SHEETS.find(s => s.key === sheet)!;
  // Derived inside the memo, not from `sheetErrors`: the `?? []` above makes a
  // fresh array each render, which would defeat the memo entirely.
  const cellErrors = useMemo(
    () => errorIndex(validation.sheets.find(s => s.sheet === sheet)?.errors ?? []),
    [validation, sheet]
  );
  const rows = draft[sheet] as unknown as RowBag[];

  const setRows = useCallback(
    (next: RowBag[]) => setDraft(d => ({ ...d, [sheet]: next }) as Gstr8Draft),
    [sheet]
  );

  const setCell = useCallback(
    (index: number, field: string, value: string) => {
      setRows(rows.map((r, i) => (i === index ? { ...r, [field]: value } : r)));
      setNote(null);
    },
    [rows, setRows]
  );

  async function save(): Promise<boolean> {
    setSaving(true);
    setNote(null);
    try {
      const res = await fetch("/api/admin/gst/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draft })
      });
      const out = await res.json();
      setNote(
        out.ok
          ? "Saved."
          : out.reason === "period_locked"
            ? "Not saved: this month is recorded as filed and locked. Unlock it on Filings & challans first, with a reason."
            : `Couldn't save: ${out.reason ?? "unknown error"}`
      );
      return !!out.ok;
    } catch {
      setNote("Couldn't reach the server.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  /**
   * The GST portal's own .xlsm, filled in, for the CA. Saves first so the file
   * holds exactly what is on screen; an empty draft is not saved over, so a
   * period nobody has keyed still downloads Table 3 built from its orders.
   */
  async function downloadWorkbook() {
    const hasRows = draft.tcs.length + draft.unrd.length + draft.amend.length + draft.amendUnrd.length > 0;
    if (hasRows && !(await save())) return;
    setNote("Preparing the workbook…");
    window.location.href = `/api/admin/gst/workbook?fy=${encodeURIComponent(draft.fy)}&month=${encodeURIComponent(draft.month)}`;
    setTimeout(() => setNote("Workbook downloaded. Open it in Excel and click Enable Content so its Validate and Generate JSON buttons work."), 1500);
  }

  async function changePeriod(fy: string, month: string) {
    setBusy("load");
    setNote(null);
    try {
      const res = await fetch(`/api/admin/gst/draft?fy=${encodeURIComponent(fy)}&month=${encodeURIComponent(month)}`);
      const out = await res.json();
      if (out.ok) setDraft(out.draft);
      else setNote("Couldn't load that period.");
    } catch {
      setNote("Couldn't reach the server.");
    } finally {
      setBusy(null);
    }
  }

  async function prefill() {
    setBusy("prefill");
    setNote(null);
    try {
      const res = await fetch(
        `/api/admin/gst/draft?fy=${encodeURIComponent(draft.fy)}&month=${encodeURIComponent(draft.month)}&prefill=1`
      );
      const out = await res.json();
      if (!out.ok) {
        setNote("Couldn't build rows from orders.");
        return;
      }
      // Replaces Tables 3 and 3.1 outright rather than appending: running it
      // twice must not double the month's supplies. Table 3.1 is sellers with
      // no GSTIN, by enrolment number (migration 102).
      const unrd = Array.isArray(out.unrd) ? out.unrd : [];
      setDraft(d => ({ ...d, tcs: out.rows, unrd }));
      setTab("tcs");
      setNote(
        out.rows.length + unrd.length === 0
          ? "No filable rows in that month."
          : `Filled ${out.rows.length} Table 3 row${out.rows.length === 1 ? "" : "s"}${
              unrd.length ? ` and ${unrd.length} Table 3.1 row${unrd.length === 1 ? "" : "s"} (unregistered sellers)` : ""
            } from orders.${out.skipped ? ` ${out.skipped} skipped — see the GST & TCS page for why.` : ""}`
      );
    } catch {
      setNote("Couldn't reach the server.");
    } finally {
      setBusy(null);
    }
  }

  const canExport = validation.errorCount === 0 && draft.tcs.length + draft.unrd.length > 0;

  return (
    <div className="space-y-4">
      {/* Home sheet: who is filing, and for what period. */}
      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <div className="flex flex-wrap items-end gap-4">
          <Field label="GSTIN of operator" hint="The platform's TCS registration">
            <input
              value={draft.gstin}
              readOnly
              className="h-10 px-3 w-48 rounded-md border border-ink-200 bg-ink-100 text-ink-700 text-sm font-mono"
            />
          </Field>
          <Field label="Financial year">
            <select
              value={draft.fy}
              onChange={e => changePeriod(e.target.value, draft.month)}
              className="h-10 px-3 rounded-md border border-ink-200 text-sm outline-none focus:border-orange-500"
            >
              {FINANCIAL_YEARS.map(y => (
                <option key={y}>{y}</option>
              ))}
            </select>
          </Field>
          <Field label="Tax period">
            <select
              value={draft.month}
              onChange={e => changePeriod(draft.fy, e.target.value)}
              className="h-10 px-3 rounded-md border border-ink-200 text-sm outline-none focus:border-orange-500"
            >
              {MONTHS.map(m => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </Field>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={prefill}
              disabled={busy !== null}
              className="h-10 px-4 inline-flex items-center gap-1.5 rounded-md border border-ink-300 text-sm font-bold hover:bg-ink-100 disabled:opacity-50"
            >
              {busy === "prefill" ? <Loader2 size={15} className="animate-spin" /> : <Wand2 size={15} strokeWidth={2} />}
              Fill Table 3 from orders
            </button>
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="h-10 px-4 inline-flex items-center gap-1.5 rounded-md border border-ink-300 text-sm font-bold hover:bg-ink-100 disabled:opacity-50"
            >
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} strokeWidth={2} />}
              Save draft
            </button>
            <button
              type="button"
              onClick={downloadWorkbook}
              disabled={saving || busy !== null}
              title="The GST portal's GSTR-8 Offline Utility (.xlsm) filled in for this period — for the CA to complete"
              className="h-10 px-4 inline-flex items-center gap-1.5 rounded-md border border-navy-800 text-navy-800 text-sm font-bold hover:bg-ink-100 disabled:opacity-50"
            >
              <FileSpreadsheet size={15} strokeWidth={2} />
              Excel for CA (.xlsm)
            </button>
            <a
              href={
                canExport
                  ? `/api/admin/gst/draft/export?fy=${encodeURIComponent(draft.fy)}&month=${encodeURIComponent(draft.month)}`
                  : undefined
              }
              aria-disabled={!canExport}
              onClick={e => {
                if (!canExport) {
                  e.preventDefault();
                  setShowErrors(true);
                }
              }}
              className={`h-10 px-4 inline-flex items-center gap-1.5 rounded-md text-sm font-bold ${
                canExport
                  ? "bg-orange-500 text-white shadow-orange hover:bg-orange-600"
                  : "bg-ink-200 text-ink-500 cursor-not-allowed"
              }`}
            >
              <Download size={15} strokeWidth={2} />
              Generate JSON
            </a>
          </div>
        </div>

        {note && <p className="text-[13px] font-semibold text-ink-700 mt-3">{note}</p>}

        {validation.header.length > 0 && (
          <ul className="mt-3 text-[13px] text-danger-700 font-semibold list-disc pl-5">
            {validation.header.map(h => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        )}

        <ValidationBar validation={validation} onShow={() => setShowErrors(v => !v)} showing={showErrors} />
        {showErrors && <ErrorList validation={validation} onGo={setTab} />}
      </section>

      {/* The tab strip, named as the workbook names its sheets. The master
          lists sit after a divider: they are reference data, not part of the
          return, and they do not carry row counts from the draft. */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setTab("readMe")}
          className={`h-9 px-3.5 rounded-md text-[13px] font-bold ${
            tab === "readMe" ? "bg-navy-900 text-white" : "bg-white border border-ink-200 text-ink-700 hover:bg-ink-100"
          }`}
        >
          Read Me
        </button>

        <span className="w-px h-6 bg-ink-200 mx-1" aria-hidden />

        {SHEETS.map(s => {
          const count = validation.sheets.find(v => v.sheet === s.key)?.errors.length ?? 0;
          const rowCount = (draft[s.key] as unknown[]).length;
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => setTab(s.key)}
              className={`h-9 px-3.5 rounded-md text-[13px] font-bold inline-flex items-center gap-1.5 ${
                tab === s.key ? "bg-navy-900 text-white" : "bg-white border border-ink-200 text-ink-700 hover:bg-ink-100"
              }`}
            >
              {s.label}
              <span className={`text-[11px] ${tab === s.key ? "text-white/70" : "text-ink-500"}`}>{rowCount}</span>
              {count > 0 && (
                <span className="text-[11px] px-1.5 rounded-pill bg-danger-500 text-white font-bold">{count}</span>
              )}
            </button>
          );
        })}

        <span className="w-px h-6 bg-ink-200 mx-1" aria-hidden />

        {([
          ["masterRd", "Suppliers Master-RD", rd.length],
          ["masterUnrd", "Suppliers Master-UNRD", unrd.length]
        ] as const).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`h-9 px-3.5 rounded-md text-[13px] font-bold inline-flex items-center gap-1.5 ${
              tab === key ? "bg-navy-900 text-white" : "bg-white border border-ink-200 text-ink-700 hover:bg-ink-100"
            }`}
          >
            {label}
            <span className={`text-[11px] ${tab === key ? "text-white/70" : "text-ink-500"}`}>{count}</span>
          </button>
        ))}

        <button
          type="button"
          onClick={() => setTab("masterData")}
          className={`h-9 px-3.5 rounded-md text-[13px] font-bold ${
            tab === "masterData"
              ? "bg-navy-900 text-white"
              : "bg-white border border-ink-200 text-ink-700 hover:bg-ink-100"
          }`}
        >
          Master sheet
        </button>
      </div>

      {tab === "readMe" && <Gstr8ReadMe hasCollectorGstin={!!draft.gstin.trim()} />}
      {tab === "masterData" && <Gstr8MasterData />}

      {tab === "masterRd" && (
        <Gstr8MasterSheet kind="rd" initialRows={rd} onChanged={setRd} />
      )}
      {tab === "masterUnrd" && (
        <Gstr8MasterSheet kind="unrd" initialRows={unrd} onChanged={setUnrd} />
      )}

      {/* The grid. Not rendered at all on a master tab rather than hidden with
          CSS: two grids in the DOM means two tables and two datalists with the
          same ids, which confuses assistive tech and anything walking the page. */}
      {!isReference && (
      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <div className="flex items-center justify-between gap-3 mb-3">
          <h2 className="font-display font-extrabold text-base">{active.label}</h2>
          <button
            type="button"
            onClick={() => setRows([...rows, { ...active.empty }])}
            className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange hover:bg-orange-600"
          >
            <Plus size={14} strokeWidth={2.5} />
            Add row
          </button>
        </div>

        {rows.length === 0 ? (
          <p className="text-sm text-ink-500 py-6 text-center">
            No rows. Add one, or fill Table 3 from the month&apos;s orders.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="text-[13px] border-collapse">
              <thead>
                <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                  <th className="py-2 pr-2 w-10">#</th>
                  {active.columns.map(c => (
                    <th key={c.field} className="py-2 pr-2 whitespace-nowrap">
                      <span className="text-ink-400 font-mono mr-1">{c.col}</span>
                      {c.label}
                      {c.required && <span className="text-danger-700">*</span>}
                    </th>
                  ))}
                  <th className="py-2 w-10" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={i} className="border-b border-ink-100">
                    <td className="py-1 pr-2 text-ink-400 tabular-nums">{i + 1}</td>
                    {active.columns.map(c => (
                      <td key={c.field} className="py-1 pr-2">
                        <Cell
                          spec={c}
                          value={row[c.field] ?? ""}
                          errors={cellErrors.get(`${i}:${c.field}`)}
                          rd={rd}
                          unrd={unrd}
                          onChange={v => setCell(i, c.field, v)}
                        />
                      </td>
                    ))}
                    <td className="py-1">
                      <button
                        type="button"
                        onClick={() => setRows(rows.filter((_, j) => j !== i))}
                        aria-label={`Delete row ${i + 1}`}
                        className="h-8 w-8 inline-flex items-center justify-center rounded-md text-ink-400 hover:bg-danger-50 hover:text-danger-700"
                      >
                        <Trash2 size={14} strokeWidth={2} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}
    </div>
  );
}

function Cell({
  spec,
  value,
  errors,
  rd,
  unrd,
  onChange
}: {
  spec: ColumnSpec;
  value: string;
  errors?: string[];
  rd: MasterSupplier[];
  unrd: MasterSupplier[];
  onChange: (v: string) => void;
}) {
  // The workbook marks a failing cell red and puts the reason in a column; the
  // reason is the title here so it is on the cell itself.
  const bad = !!errors?.length;
  const base = `h-9 px-2 rounded-md border text-[13px] outline-none focus:border-orange-500 ${
    bad ? "border-danger-500 bg-danger-50" : "border-ink-200"
  } ${spec.width ?? "w-32"}`;

  if (spec.kind === "action") {
    return (
      <select value={value} onChange={e => onChange(e.target.value)} className={base} title={errors?.join(" · ")}>
        <option>Add</option>
        <option>Delete</option>
      </select>
    );
  }
  if (spec.kind === "pos") {
    return (
      <select value={value} onChange={e => onChange(e.target.value)} className={base} title={errors?.join(" · ")}>
        <option value="">—</option>
        {GST_STATES.map(s => (
          <option key={s.code} value={s.code}>
            {s.code}-{s.name}
          </option>
        ))}
      </select>
    );
  }
  if (spec.kind === "month") {
    return (
      <select value={value} onChange={e => onChange(e.target.value)} className={base} title={errors?.join(" · ")}>
        <option value="">—</option>
        {MONTHS.map(m => (
          <option key={m}>{m}</option>
        ))}
      </select>
    );
  }
  if (spec.kind === "fy") {
    return (
      <select value={value} onChange={e => onChange(e.target.value)} className={base} title={errors?.join(" · ")}>
        <option value="">—</option>
        {FINANCIAL_YEARS.map(y => (
          <option key={y}>{y}</option>
        ))}
      </select>
    );
  }

  // Which master list backs this field: GSTIN columns take Suppliers
  // Master-RD, enrolment-number columns take Master-UNRD, exactly as the
  // workbook wires its two pickers.
  const isGstin = spec.field.endsWith("gstin");
  const isEnrolment = spec.field.endsWith("enrolment_no");
  const master = isGstin ? rd : isEnrolment ? unrd : null;
  const listId = isGstin ? "gstr8-master-rd" : isEnrolment ? "gstr8-master-unrd" : undefined;
  const identity = isGstin || isEnrolment;

  return (
    <>
      <input
        value={value}
        onChange={e => onChange(identity ? e.target.value.toUpperCase() : e.target.value)}
        inputMode={spec.kind === "amount" ? "decimal" : undefined}
        list={listId}
        maxLength={isGstin ? 15 : isEnrolment ? 30 : undefined}
        title={errors?.join(" · ")}
        className={`${base} ${spec.kind === "amount" ? "text-right tabular-nums" : ""} ${identity ? "font-mono" : ""}`}
      />
      {/* The workbook's "Enable suppliers' Master drop down", as a datalist so
          the field still accepts an identifier typed or pasted from anywhere —
          the workbook's "Disable" button exists for the same reason. */}
      {master && listId && (
        <datalist id={listId}>
          {master.map(s => (
            <option key={s.identifier} value={s.identifier}>
              {s.name}
            </option>
          ))}
        </datalist>
      )}
    </>
  );
}

function ValidationBar({
  validation,
  onShow,
  showing
}: {
  validation: ReturnType<typeof validateDraft>;
  onShow: () => void;
  showing: boolean;
}) {
  const ok = validation.errorCount === 0;
  return (
    <div
      className={`mt-3 flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-[13px] font-semibold ${
        ok ? "border-success-500 bg-success-50 text-success-700" : "border-danger-500 bg-danger-50 text-danger-700"
      }`}
    >
      {ok ? <CheckCircle2 size={16} strokeWidth={2} /> : <AlertTriangle size={16} strokeWidth={2} />}
      {ok ? "Validation passed — every sheet is clean." : `${validation.errorCount} validation errors`}
      {!ok && (
        <button type="button" onClick={onShow} className="underline ml-1">
          {showing ? "Hide" : "Show all"}
        </button>
      )}
    </div>
  );
}

function ErrorList({
  validation,
  onGo
}: {
  validation: ReturnType<typeof validateDraft>;
  onGo: (s: Gstr8SheetKey) => void;
}) {
  const label = (k: Gstr8SheetKey) => SHEETS.find(s => s.key === k)!.label;
  return (
    <div className="mt-2 max-h-64 overflow-y-auto rounded-md border border-ink-200">
      <table className="w-full text-[12px]">
        <tbody>
          {validation.sheets.flatMap(s =>
            s.errors.map((e: CellError, i: number) => (
              <tr key={`${s.sheet}-${i}`} className="border-b border-ink-100 last:border-0">
                <td className="py-1.5 px-2 whitespace-nowrap">
                  <button type="button" onClick={() => onGo(s.sheet)} className="text-orange-600 font-bold hover:underline">
                    {label(s.sheet)}
                  </button>
                </td>
                <td className="py-1.5 px-2 text-ink-500 whitespace-nowrap">row {e.row + 1}</td>
                <td className="py-1.5 px-2 font-mono text-ink-500 whitespace-nowrap">{e.field}</td>
                <td className="py-1.5 px-2 text-ink-700">{e.message}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="text-[11px] font-bold text-ink-600 uppercase tracking-wider block">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <p className="text-[11px] text-ink-500 mt-0.5">{hint}</p>}
    </div>
  );
}
