"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Save, Trash2, Loader2 } from "lucide-react";
import type { GstRateReferenceRow } from "@/features/admin/server";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";

// Editable reference for the "typical GST rate" badge shown next to the HSN
// description on the product forms (components/HsnCodeField.tsx). GST rate
// schedules change by government notification, so this lives in the DB and
// is editable here rather than hardcoded — it never feeds checkout/invoice
// math, which stays on the flat platform GST rate.
export function GstRateReferenceManager({ rows }: { rows: GstRateReferenceRow[] }) {
  const router = useRouter();
  const [busyChapter, setBusyChapter] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [drafts, setDrafts] = useState<Record<string, { label: string; rate_pct: string }>>(
    Object.fromEntries(rows.map(r => [r.hsn_chapter, { label: r.label, rate_pct: String(r.rate_pct) }]))
  );

  const [newChapter, setNewChapter] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [newRate, setNewRate] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function setDraft(chapter: string, patch: Partial<{ label: string; rate_pct: string }>) {
    setDrafts(d => ({ ...d, [chapter]: { ...d[chapter], ...patch } }));
  }

  async function save(chapter: string) {
    const draft = drafts[chapter];
    setBusyChapter(chapter);
    setError(null);
    try {
      const res = await fetch("/api/admin/gst-rates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hsn_chapter: chapter, label: draft.label, rate_pct: Number(draft.rate_pct) })
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) setError(out.reason ?? "Couldn't save.");
      else startTransition(() => router.refresh());
    } finally {
      setBusyChapter(null);
    }
  }

  async function del(chapter: string) {
    if (!confirm(`Remove the reference rate for HSN chapter ${chapter}? The badge just won't show for that chapter anymore.`)) return;
    setBusyChapter(chapter);
    setError(null);
    try {
      const res = await fetch(`/api/admin/gst-rates/${chapter}`, { method: "DELETE" });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) setError(out.reason ?? "Couldn't delete.");
      else startTransition(() => router.refresh());
    } finally {
      setBusyChapter(null);
    }
  }

  async function create() {
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/gst-rates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hsn_chapter: newChapter, label: newLabel, rate_pct: Number(newRate) })
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) {
        setError(out.reason ?? "Couldn't add.");
        return;
      }
      setNewChapter(""); setNewLabel(""); setNewRate("");
      startTransition(() => router.refresh());
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-600">
        Reference only — shown next to the HSN description when a seller/admin enters a code. Never used in checkout
        or invoice totals (those stay on the flat platform GST rate). Update the rate here when the government changes
        a chapter&apos;s GST slab, no deploy needed.
      </p>

      {error && <p className="text-danger-700 text-sm font-semibold">{error}</p>}

      {/* Add new chapter */}
      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base flex items-center gap-2">
          <Plus size={16} strokeWidth={1.75} className="text-orange-600" /> Add HSN chapter
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-[100px_1fr_120px_auto] gap-3 mt-3 items-end">
          <Field label="Chapter">
            <input
              value={newChapter}
              onChange={e => setNewChapter(e.target.value.replace(/\D/g, "").slice(0, 2))}
              placeholder="84"
              className="input"
            />
          </Field>
          <Field label="What it covers">
            <input value={newLabel} onChange={e => setNewLabel(e.target.value)} placeholder="e.g. Machinery & computers" className="input" />
          </Field>
          <Field label="Rate %">
            <input type="number" min={0} max={100} step={0.01} value={newRate} onChange={e => setNewRate(e.target.value)} placeholder="18" className="input" />
          </Field>
          <button
            type="button"
            disabled={creating || !newChapter || !newLabel || newRate === ""}
            onClick={create}
            className="h-10 px-4 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange hover:bg-orange-600 disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            {creating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} strokeWidth={2} />}
            Add
          </button>
        </div>
      </section>

      {rows.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
          No chapters configured — the HSN picker won&apos;t show a rate badge until you add one.
        </div>
      ) : (
        <>
          {/* Mobile */}
          <DataCardList>
            {rows.map(r => {
              const draft = drafts[r.hsn_chapter] ?? { label: r.label, rate_pct: String(r.rate_pct) };
              const busy = busyChapter === r.hsn_chapter;
              return (
                <DataCard key={`m-${r.hsn_chapter}`}>
                  <DataCardHeader trailing={<span className="font-mono font-bold">{r.hsn_chapter}</span>}>
                    <div className="text-[11px] text-ink-500">
                      Updated {new Date(r.updated_at).toLocaleDateString("en-IN")}
                    </div>
                  </DataCardHeader>
                  <DataCardRow label="Covers">
                    <input value={draft.label} onChange={e => setDraft(r.hsn_chapter, { label: e.target.value })} className="input text-right" />
                  </DataCardRow>
                  <DataCardRow label="Rate %">
                    <input type="number" min={0} max={100} step={0.01} value={draft.rate_pct} onChange={e => setDraft(r.hsn_chapter, { rate_pct: e.target.value })} className="input text-right" />
                  </DataCardRow>
                  <DataCardActions>
                    {busy ? (
                      <Loader2 size={16} className="animate-spin text-ink-500" />
                    ) : (
                      <>
                        <button type="button" onClick={() => save(r.hsn_chapter)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-ink-200 text-ink-700 text-[12px] font-bold hover:bg-ink-100">
                          <Save size={13} strokeWidth={2} /> Save
                        </button>
                        <button type="button" onClick={() => del(r.hsn_chapter)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-danger-200 text-danger-700 text-[12px] font-bold hover:bg-danger-50">
                          <Trash2 size={13} strokeWidth={2} />
                        </button>
                      </>
                    )}
                  </DataCardActions>
                </DataCard>
              );
            })}
          </DataCardList>

          {/* Desktop */}
          <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-ink-100 text-ink-600 text-[11px] font-bold uppercase tracking-wider">
                <tr>
                  <th className="text-left px-4 py-2.5">Chapter</th>
                  <th className="text-left px-4 py-2.5">Covers</th>
                  <th className="text-left px-4 py-2.5 w-28">Rate %</th>
                  <th className="text-left px-4 py-2.5">Updated</th>
                  <th className="text-right px-4 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {rows.map(r => {
                  const draft = drafts[r.hsn_chapter] ?? { label: r.label, rate_pct: String(r.rate_pct) };
                  const busy = busyChapter === r.hsn_chapter;
                  return (
                    <tr key={r.hsn_chapter} className={busy ? "opacity-50" : ""}>
                      <td className="px-4 py-3 font-mono font-bold">{r.hsn_chapter}</td>
                      <td className="px-4 py-3">
                        <input value={draft.label} onChange={e => setDraft(r.hsn_chapter, { label: e.target.value })} className="input" />
                      </td>
                      <td className="px-4 py-3">
                        <input type="number" min={0} max={100} step={0.01} value={draft.rate_pct} onChange={e => setDraft(r.hsn_chapter, { rate_pct: e.target.value })} className="input" />
                      </td>
                      <td className="px-4 py-3 text-[12px] text-ink-500">{new Date(r.updated_at).toLocaleDateString("en-IN")}</td>
                      <td className="px-4 py-3 text-right">
                        {busy ? (
                          <Loader2 size={16} className="inline-block animate-spin text-ink-500" />
                        ) : (
                          <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => save(r.hsn_chapter)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-ink-200 text-ink-700 text-[12px] font-bold hover:bg-ink-100">
                              <Save size={13} strokeWidth={2} /> Save
                            </button>
                            <button type="button" onClick={() => del(r.hsn_chapter)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-danger-200 text-danger-700 text-[12px] font-bold hover:bg-danger-50">
                              <Trash2 size={13} strokeWidth={2} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <style>{`
        .input {
          width: 100%; height: 40px; padding: 0 12px;
          border: 1px solid var(--tk-ink-200, #e5e7eb); border-radius: 6px;
          font-size: 13px; outline: none; background: white;
        }
        .input:focus { border-color: var(--tk-orange-500, #FF7A0F); }
      `}</style>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600 mb-1">{label}</div>
      {children}
    </label>
  );
}
