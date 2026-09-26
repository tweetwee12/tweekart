"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Save, Search, X } from "lucide-react";
import type { HsnKind, HsnSearchRow, HsnStats } from "@/features/hsn/types";

/**
 * The HSN master as a grid you type rates into.
 *
 * The first manager was a search box that edited one code at a time, defaulting
 * to the 78 codes listings actually use. That is the right shape for "what did
 * this seller pick", and the wrong one for the job of rating the master: 22,614
 * codes cannot be rated one modal at a time, and the ones nobody has listed yet
 * are exactly the ones a rate is missing for.
 *
 * So: a stable, paged table over the whole master. Type into the rate column,
 * move on, save the screen. Keywords are edited as a list of chips rather than
 * a space-separated string, because that string is what the search index is
 * built from and a stray comma quietly breaks a term.
 *
 * Nothing saves until Save is pressed. An admin filling in a column should be
 * able to change their mind about a row four rows later.
 */

type RateFilter = "all" | "rated" | "unrated" | "in_use";

type Edit = { gst_rate_pct: string; rate_note: string; keywords: string };

export function HsnRateGrid({ stats }: { stats: HsnStats }) {
  const [rows, setRows] = useState<HsnSearchRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<HsnKind | "">("");
  const [rate, setRate] = useState<RateFilter>("all");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState<Array<{ code: string; reason: string }>>([]);
  // Only what the admin has actually changed, keyed by code. Rows they typed
  // into and then reverted drop out, so Save never writes a no-op.
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(
    async (opts: { q: string; kind: string; rate: RateFilter; page: number; pageSize: number }) => {
      setLoading(true);
      try {
        const sp = new URLSearchParams({
          q: opts.q,
          rate: opts.rate,
          page: String(opts.page),
          pageSize: String(opts.pageSize)
        });
        if (opts.kind) sp.set("kind", opts.kind);
        const res = await fetch(`/api/admin/hsn/browse?${sp}`);
        const out = await res.json();
        if (out.ok) {
          setRows(out.rows);
          setTotal(out.total);
        } else {
          setNote(out.reason ?? "Couldn't load codes.");
        }
      } catch {
        setNote("Couldn't reach the server.");
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Filters reset to page 1: staying on page 40 of a different result set shows
  // an empty screen that reads as "no codes" rather than "wrong page".
  useEffect(() => {
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => void load({ q: q.trim(), kind, rate, page, pageSize }), 250);
    return () => {
      if (debounce.current) clearTimeout(debounce.current);
    };
  }, [q, kind, rate, page, pageSize, load]);

  const dirtyCount = Object.keys(edits).length;

  function editOf(r: HsnSearchRow): Edit {
    return (
      edits[r.code] ?? {
        gst_rate_pct: r.gst_rate_pct == null ? "" : String(r.gst_rate_pct),
        rate_note: r.rate_note ?? "",
        keywords: r.keywords ?? ""
      }
    );
  }

  function setEdit(r: HsnSearchRow, patch: Partial<Edit>) {
    setNote(null);
    setEdits(prev => {
      const base = prev[r.code] ?? {
        gst_rate_pct: r.gst_rate_pct == null ? "" : String(r.gst_rate_pct),
        rate_note: r.rate_note ?? "",
        keywords: r.keywords ?? ""
      };
      const next = { ...base, ...patch };
      const unchanged =
        next.gst_rate_pct === (r.gst_rate_pct == null ? "" : String(r.gst_rate_pct)) &&
        next.rate_note === (r.rate_note ?? "") &&
        next.keywords === (r.keywords ?? "");
      const out = { ...prev };
      if (unchanged) delete out[r.code];
      else out[r.code] = next;
      return out;
    });
  }

  async function save() {
    const payload = Object.entries(edits).map(([code, e]) => ({
      code,
      gst_rate_pct: e.gst_rate_pct.trim() === "" ? null : Number(e.gst_rate_pct),
      rate_note: e.rate_note.trim() || null,
      keywords: e.keywords.trim()
    }));
    if (payload.length === 0) return;

    setSaving(true);
    setNote(null);
    setFailed([]);
    try {
      const res = await fetch("/api/admin/hsn/browse", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ edits: payload })
      });
      const out = await res.json();
      if (!out.ok) {
        setNote(out.reason ?? "Couldn't save.");
        return;
      }
      setFailed(out.failed ?? []);
      // Keep only the rows that failed, so a partial save does not silently
      // drop the edits that still need attention.
      const stillBad = new Set((out.failed ?? []).map((f: { code: string }) => f.code));
      setEdits(prev => Object.fromEntries(Object.entries(prev).filter(([c]) => stillBad.has(c))));
      setNote(
        out.failed?.length
          ? `Saved ${out.saved}. ${out.failed.length} could not be saved.`
          : `Saved ${out.saved} ${out.saved === 1 ? "rate" : "rates"}.`
      );
      await load({ q: q.trim(), kind, rate, page, pageSize });
    } catch {
      setNote("Couldn't reach the server.");
    } finally {
      setSaving(false);
    }
  }

  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const failedBy = new Map(failed.map(f => [f.code, f.reason]));

  return (
    <div className="space-y-4">
      {/* Filters. "All" is the default, not "in use": the codes nobody has
          listed yet are precisely the ones missing a rate. */}
      <section className="bg-white border border-ink-200 rounded-xl p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[240px]">
            <label htmlFor="hsn-q" className="text-[11px] font-bold text-ink-600 uppercase tracking-wider block">
              Search
            </label>
            <div className="relative mt-1">
              <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                id="hsn-q"
                value={q}
                onChange={e => {
                  setQ(e.target.value);
                  setPage(1);
                }}
                placeholder="Code or keyword — 8471, saree, mobile phone"
                className="h-10 w-full pl-8 pr-8 rounded-md border border-ink-200 text-sm outline-none focus:border-orange-500"
              />
              {q && (
                <button
                  type="button"
                  onClick={() => {
                    setQ("");
                    setPage(1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-400 hover:text-ink-700"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          <Select
            label="Type"
            value={kind}
            onChange={v => {
              setKind(v as HsnKind | "");
              setPage(1);
            }}
            options={[
              ["", "All"],
              ["hsn", "Goods (HSN)"],
              ["sac", "Services (SAC)"]
            ]}
          />
          <Select
            label="Rate"
            value={rate}
            onChange={v => {
              setRate(v as RateFilter);
              setPage(1);
            }}
            options={[
              ["all", `All (${stats.total})`],
              ["unrated", "No rate set"],
              ["rated", `Rated (${stats.rated})`],
              ["in_use", `In use (${stats.in_use})`]
            ]}
          />
          <Select
            label="Rows"
            value={String(pageSize)}
            onChange={v => {
              setPageSize(Number(v));
              setPage(1);
            }}
            options={[
              ["25", "25"],
              ["50", "50"],
              ["100", "100"],
              ["200", "200"]
            ]}
          />

          <div className="ml-auto flex items-center gap-2">
            {dirtyCount > 0 && (
              <button
                type="button"
                onClick={() => setEdits({})}
                className="h-10 px-3.5 rounded-md border border-ink-300 text-[13px] font-bold hover:bg-ink-100"
              >
                Discard {dirtyCount}
              </button>
            )}
            <button
              type="button"
              onClick={save}
              disabled={saving || dirtyCount === 0}
              className="h-10 px-4 inline-flex items-center gap-1.5 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange enabled:hover:bg-orange-600 disabled:opacity-40"
            >
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} strokeWidth={2} />}
              {dirtyCount > 0 ? `Save ${dirtyCount}` : "Save"}
            </button>
          </div>
        </div>

        {note && (
          <p
            className={`mt-3 flex items-center gap-1.5 text-[13px] font-semibold ${
              failed.length ? "text-danger-700" : "text-success-700"
            }`}
          >
            {failed.length ? <AlertTriangle size={15} /> : <CheckCircle2 size={15} />}
            {note}
          </p>
        )}
      </section>

      {/* The grid. */}
      <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] border-collapse">
            <thead className="bg-[var(--bg-page)] sticky top-0 z-10">
              <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                <th className="py-2.5 px-3 w-24">Code</th>
                <th className="py-2.5 px-3">Description</th>
                <th className="py-2.5 px-3 w-[22rem]">Keywords</th>
                <th className="py-2.5 px-3 w-28 text-right">GST %</th>
                <th className="py-2.5 px-3 w-56">Note</th>
                <th className="py-2.5 px-3 w-20 text-right">In use</th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-ink-500">
                    Loading…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-ink-500">
                    No codes match that.
                  </td>
                </tr>
              ) : (
                rows.map(r => {
                  const e = editOf(r);
                  const dirty = !!edits[r.code];
                  const bad = failedBy.get(r.code);
                  return (
                    <tr
                      key={r.code}
                      className={`border-b border-ink-100 align-top ${
                        bad ? "bg-danger-50" : dirty ? "bg-orange-50" : ""
                      }`}
                    >
                      <td className="py-1.5 px-3 font-mono whitespace-nowrap">{r.code}</td>
                      <td className="py-1.5 px-3">
                        <span className="block">{r.description}</span>
                        {r.parent_description && (
                          <span className="block text-[11px] text-ink-500">{r.parent_description}</span>
                        )}
                        {bad && <span className="block text-[11px] text-danger-700 font-semibold">{bad}</span>}
                      </td>
                      <td className="py-1.5 px-3">
                        <KeywordList value={e.keywords} onChange={v => setEdit(r, { keywords: v })} />
                      </td>
                      <td className="py-1.5 px-3">
                        <input
                          value={e.gst_rate_pct}
                          onChange={ev => setEdit(r, { gst_rate_pct: ev.target.value.replace(/[^0-9.]/g, "") })}
                          inputMode="decimal"
                          placeholder={
                            r.effective_rate_pct == null
                              ? "—"
                              : r.rate_source === "code"
                                ? ""
                                : `${r.effective_rate_pct} (${r.rate_source})`
                          }
                          title={
                            r.rate_source && r.rate_source !== "code"
                              ? `Inherited: ${r.effective_rate_pct}% from the ${r.rate_source}. Type a number to set this code's own rate.`
                              : undefined
                          }
                          className="h-8 w-full px-2 rounded-md border border-ink-200 text-right tabular-nums outline-none focus:border-orange-500"
                        />
                      </td>
                      <td className="py-1.5 px-3">
                        <input
                          value={e.rate_note}
                          onChange={ev => setEdit(r, { rate_note: ev.target.value })}
                          placeholder="e.g. 5% up to ₹1000"
                          className="h-8 w-full px-2 rounded-md border border-ink-200 outline-none focus:border-orange-500"
                        />
                      </td>
                      <td className="py-1.5 px-3 text-right tabular-nums text-ink-500">
                        {r.usage_count || ""}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-ink-200 text-[13px]">
          <span className="text-ink-600 tabular-nums">
            {total.toLocaleString("en-IN")} codes · page {page} of {lastPage.toLocaleString("en-IN")}
            {loading && rows.length > 0 && <span className="text-ink-400"> · loading…</span>}
          </span>
          <div className="flex items-center gap-1.5">
            {/* Paging keeps unsaved edits: they are keyed by code, not by row
                position, so coming back to a page shows them still there. */}
            <PageButton disabled={page <= 1} onClick={() => setPage(1)} label="First" />
            <PageButton disabled={page <= 1} onClick={() => setPage(p => p - 1)} label="←" />
            <PageButton disabled={page >= lastPage} onClick={() => setPage(p => p + 1)} label="→" />
            <PageButton disabled={page >= lastPage} onClick={() => setPage(lastPage)} label="Last" />
          </div>
        </div>
      </section>

      {dirtyCount > 0 && (
        <p className="text-[12px] text-ink-500">
          {dirtyCount} unsaved {dirtyCount === 1 ? "change" : "changes"}. They survive paging and filtering, but not
          a reload.
        </p>
      )}
    </div>
  );
}

/**
 * Keywords as chips over a space-separated string.
 *
 * The string behind this is what the search index is built from, so it has to
 * stay space separated and lower case. Editing it as free text meant a stray
 * comma turned two terms into one that matches nothing; chips make each term a
 * thing you can see and remove.
 */
function KeywordList({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState("");
  const terms = value.split(/\s+/).map(t => t.trim()).filter(Boolean);

  const commit = (raw: string) => {
    // Space, comma and Enter all end a term — whichever the typist reaches for.
    const next = raw
      .toLowerCase()
      .split(/[,\s]+/)
      .map(t => t.trim())
      .filter(Boolean);
    if (next.length === 0) return;
    onChange([...new Set([...terms, ...next])].join(" "));
    setDraft("");
  };

  return (
    <div className="flex flex-wrap items-center gap-1">
      {terms.map(t => (
        <span
          key={t}
          className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-pill bg-ink-100 text-[12px] text-ink-700"
        >
          {t}
          <button
            type="button"
            onClick={() => onChange(terms.filter(x => x !== t).join(" "))}
            aria-label={`Remove keyword ${t}`}
            className="text-ink-400 hover:text-danger-700"
          >
            <X size={11} strokeWidth={2.5} />
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={e => {
          const v = e.target.value;
          if (/[,\s]$/.test(v)) commit(v);
          else setDraft(v);
        }}
        onKeyDown={e => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit(draft);
          } else if (e.key === "Backspace" && draft === "" && terms.length > 0) {
            onChange(terms.slice(0, -1).join(" "));
          }
        }}
        onBlur={() => commit(draft)}
        placeholder={terms.length ? "" : "add a word"}
        className="h-7 flex-1 min-w-[5rem] px-1.5 rounded border border-transparent text-[12px] outline-none focus:border-orange-500"
      />
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  options
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Array<readonly [string, string]>;
}) {
  return (
    <div>
      <span className="text-[11px] font-bold text-ink-600 uppercase tracking-wider block">{label}</span>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        className="h-10 mt-1 px-2.5 rounded-md border border-ink-200 text-sm outline-none focus:border-orange-500"
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

function PageButton({ disabled, onClick, label }: { disabled: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="h-8 px-3 rounded-md border border-ink-200 text-[13px] font-bold hover:bg-ink-100 disabled:opacity-40 disabled:hover:bg-transparent"
    >
      {label}
    </button>
  );
}
