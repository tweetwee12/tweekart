"use client";
import { useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Loader2, Plus, Save, Trash2 } from "lucide-react";
import type { MasterSupplier, SupplierKind } from "@/features/admin/server/gstr8Suppliers";

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

/**
 * Suppliers Master-RD and Master-UNRD, as the workbook has them.
 *
 * Two lists the filer maintains, feeding the pickers on the data sheets. They
 * are their own storage and their own save, separate from the draft: a master
 * list outlives any one return period, which is the whole point of it.
 *
 * RD can be filled from the platform's sellers in one step. UNRD cannot —
 * an enrolment number for an unregistered supplier is recorded nowhere else in
 * this database, so every line is typed. The empty state says so rather than
 * leaving someone to wonder why the import button is missing.
 */
export function Gstr8MasterSheet({
  kind,
  initialRows,
  onChanged
}: {
  kind: SupplierKind;
  initialRows: MasterSupplier[];
  /** Lets the parent refresh the dropdowns on the data sheets after a save. */
  onChanged: (rows: MasterSupplier[]) => void;
}) {
  const [rows, setRows] = useState<MasterSupplier[]>(initialRows);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const isRd = kind === "rd";
  const idLabel = isRd ? "GSTIN of supplier" : "Enrolment no. of supplier";

  // Same shape of check the data sheets use, so a bad entry is caught where it
  // is typed rather than when a return is built from it.
  const errors = rows.map((r, i) => {
    const id = r.identifier.trim().toUpperCase();
    if (!id) return "Required";
    if (isRd && !GSTIN_RE.test(id)) return "Invalid GSTIN";
    if (rows.findIndex(o => o.identifier.trim().toUpperCase() === id) !== i) return "Duplicate";
    return null;
  });
  const errorCount = errors.filter(Boolean).length;

  function update(index: number, patch: Partial<MasterSupplier>) {
    setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
    setNote(null);
  }

  async function save() {
    setSaving(true);
    setNote(null);
    try {
      const res = await fetch("/api/admin/gst/suppliers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, rows })
      });
      const out = await res.json();
      if (out.ok) {
        setNote(`Saved ${out.count} ${out.count === 1 ? "supplier" : "suppliers"}.`);
        onChanged(rows);
      } else {
        setNote(`Couldn't save: ${out.reason ?? "unknown error"}`);
      }
    } catch {
      setNote("Couldn't reach the server.");
    } finally {
      setSaving(false);
    }
  }

  async function importSellers() {
    setImporting(true);
    setNote(null);
    try {
      const res = await fetch("/api/admin/gst/suppliers?kind=rd&fromSellers=1");
      const out = await res.json();
      if (!out.ok) {
        setNote("Couldn't read the seller list.");
        return;
      }
      // Merge, never replace: a GSTIN somebody typed for a supplier this
      // platform has never heard of has to survive an import.
      const byId = new Map(rows.map(r => [r.identifier.trim().toUpperCase(), r]));
      let added = 0;
      for (const s of out.rows as MasterSupplier[]) {
        const key = s.identifier.trim().toUpperCase();
        if (byId.has(key)) {
          // Keep a name the filer typed; fill one only when it is blank.
          const existing = byId.get(key)!;
          byId.set(key, { ...existing, name: existing.name.trim() || s.name });
        } else {
          byId.set(key, s);
          added++;
        }
      }
      const merged = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
      setRows(merged);
      setNote(
        added === 0
          ? "Every seller GSTIN is already on the list."
          : `Added ${added}. Press Save to keep them.`
      );
    } catch {
      setNote("Couldn't reach the server.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <section className="bg-white border border-ink-200 rounded-xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
        <h2 className="font-display font-extrabold text-base">
          {isRd ? "Suppliers Master-RD" : "Suppliers Master-UNRD"}
        </h2>
        <div className="flex items-center gap-2">
          {isRd && (
            <button
              type="button"
              onClick={importSellers}
              disabled={importing}
              className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-md border border-ink-300 text-[13px] font-bold hover:bg-ink-100 disabled:opacity-50"
            >
              {importing ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} strokeWidth={2} />}
              Import from sellers
            </button>
          )}
          <button
            type="button"
            onClick={() => setRows([...rows, { identifier: "", name: "", from_sellers: false }])}
            className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-md border border-ink-300 text-[13px] font-bold hover:bg-ink-100"
          >
            <Plus size={14} strokeWidth={2.5} />
            Add row
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange hover:bg-orange-600 disabled:opacity-50"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} strokeWidth={2} />}
            Save list
          </button>
        </div>
      </div>

      <p className="text-[13px] text-ink-600 max-w-3xl">
        {isRd ? (
          <>
            GSTINs offered in the picker on <strong>3 TCS</strong> and <strong>4 Amend</strong>. Import your sellers,
            then add anyone else you file against.
          </>
        ) : (
          <>
            Enrolment numbers offered on <strong>3.1 UNRD</strong> and <strong>4.1 Amend-UNRD</strong>. Nothing in
            Tweekart records these, so there is nothing to import &mdash; every line is typed and kept here.
          </>
        )}
      </p>

      {note && <p className="text-[13px] font-semibold text-ink-700 mt-3">{note}</p>}

      <div
        className={`mt-3 flex items-center gap-2 rounded-md border px-3 py-2 text-[13px] font-semibold ${
          errorCount === 0
            ? "border-success-500 bg-success-50 text-success-700"
            : "border-danger-500 bg-danger-50 text-danger-700"
        }`}
      >
        {errorCount === 0 ? <CheckCircle2 size={16} strokeWidth={2} /> : <AlertTriangle size={16} strokeWidth={2} />}
        {errorCount === 0
          ? `${rows.length} ${rows.length === 1 ? "supplier" : "suppliers"} on the list.`
          : `${errorCount} rows need fixing.`}
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-ink-500 py-6 text-center">
          {isRd ? "Nothing yet — import your sellers to start." : "Nothing yet — add the enrolment numbers you file against."}
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="text-[13px] border-collapse">
            <thead>
              <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                <th className="py-2 pr-2 w-10">#</th>
                <th className="py-2 pr-2">
                  <span className="text-ink-400 font-mono mr-1">B</span>
                  {idLabel}
                  <span className="text-danger-700">*</span>
                </th>
                <th className="py-2 pr-2">
                  <span className="text-ink-400 font-mono mr-1">C</span>
                  {isRd ? "Trade / Legal name" : "Name of supplier"}
                </th>
                <th className="py-2 pr-2">Source</th>
                <th className="py-2 w-10" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-b border-ink-100">
                  <td className="py-1 pr-2 text-ink-400 tabular-nums">{i + 1}</td>
                  <td className="py-1 pr-2">
                    <input
                      value={r.identifier}
                      onChange={e => update(i, { identifier: e.target.value.toUpperCase(), from_sellers: false })}
                      maxLength={isRd ? 15 : 30}
                      title={errors[i] ?? undefined}
                      className={`h-9 px-2 w-48 rounded-md border text-[13px] font-mono outline-none focus:border-orange-500 ${
                        errors[i] ? "border-danger-500 bg-danger-50" : "border-ink-200"
                      }`}
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <input
                      value={r.name}
                      onChange={e => update(i, { name: e.target.value })}
                      className="h-9 px-2 w-64 rounded-md border border-ink-200 text-[13px] outline-none focus:border-orange-500"
                    />
                  </td>
                  <td className="py-1 pr-2 text-[12px] text-ink-500">
                    {r.from_sellers ? "From sellers" : "Added here"}
                  </td>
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
  );
}
