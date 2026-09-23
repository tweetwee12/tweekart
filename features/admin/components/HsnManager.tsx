"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import { describeRateSource, type HsnSearchRow, type HsnStats } from "@/features/hsn/types";
import { InvalidHsnFixer } from "./InvalidHsnFixer";

type Filter = "all" | "in_use" | "unrated" | "sac";

/**
 * Admin → HSN manager. Search the CBIC master, and set the GST rate (and the
 * search keywords) on any code.
 *
 * Two things shape this screen:
 *  - **22,614 codes, 78 in use.** Rating everything is neither possible nor
 *    useful, so "In use" is the default filter: those are the codes that decide
 *    what appears on invoices today.
 *  - **A rate is a legal fact.** Nothing here guesses one. A blank rate shows as
 *    "not set", never 0% — 0% is real (nil-rated food). Where a rate is
 *    inherited from a parent heading or the chapter table, the row says so.
 */
export function HsnManager({ initial, stats }: { initial: HsnSearchRow[]; stats: HsnStats }) {
  const [rows, setRows] = useState<HsnSearchRow[]>(initial);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("in_use");
  const [loading, setLoading] = useState(false);
  const [savingCode, setSavingCode] = useState<string | null>(null);
  const [savedCode, setSavedCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [showFixer, setShowFixer] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async (query: string, f: Filter) => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ q: query, limit: "60" });
    if (f === "unrated") params.set("unrated", "1");
    if (f === "sac") params.set("kind", "sac");
    else if (f !== "all") params.set("kind", "hsn");
    try {
      const res = await fetch(`/api/admin/hsn?${params}`);
      const data = (await res.json()) as { ok: boolean; items?: HsnSearchRow[]; reason?: string };
      if (!data.ok) throw new Error(data.reason ?? "failed");
      let items = data.items ?? [];
      // "In use" is a property of the row, not something the RPC filters on —
      // it shares its ordering with every other view.
      if (f === "in_use") items = items.filter(r => r.usage_count > 0);
      setRows(items);
    } catch {
      setError("Couldn't load HSN codes. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void load(q.trim(), filter), 250);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [q, filter, load]);

  async function save(code: string, patch: { gst_rate_pct: number | null; rate_note: string | null; keywords: string | null }) {
    setSavingCode(code);
    setError(null);
    try {
      const res = await fetch("/api/admin/hsn", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, ...patch })
      });
      const data = (await res.json()) as { ok: boolean; reason?: string };
      if (!data.ok) throw new Error(data.reason ?? "failed");
      setSavedCode(code);
      setTimeout(() => setSavedCode(null), 1500);
      await load(q.trim(), filter);
    } catch (e) {
      setError((e as Error).message === "failed" ? "Couldn't save." : (e as Error).message);
    } finally {
      setSavingCode(null);
    }
  }

  async function refreshUsage() {
    setRefreshing(true);
    try {
      await fetch("/api/admin/hsn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "refresh_usage" })
      });
      await load(q.trim(), filter);
    } finally {
      setRefreshing(false);
    }
  }

  const tabs: Array<{ value: Filter; label: string }> = [
    { value: "in_use", label: `In use (${stats.in_use})` },
    { value: "unrated", label: "No rate set" },
    { value: "all", label: `All HSN (${stats.total - 681})` },
    { value: "sac", label: "Services (SAC)" }
  ];

  return (
    <div className="space-y-4">
      <section className="bg-white border border-ink-200 rounded-xl p-4 md:p-5">
        <div className="flex flex-wrap items-end gap-3 justify-between">
          <div className="relative flex-1 min-w-[260px]">
            <Search size={15} strokeWidth={1.75} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="Search by keyword or code — saree, mouse, 8471"
              aria-label="Search HSN codes"
              className="w-full h-10 pl-9 pr-3 rounded-md border border-ink-200 text-sm font-ui outline-none focus:border-orange-500"
            />
          </div>
          <button
            type="button"
            onClick={refreshUsage}
            disabled={refreshing}
            className="h-10 px-3.5 rounded-md border border-ink-300 text-[13px] font-bold text-ink-700 hover:bg-ink-100 disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            <RefreshCw size={14} strokeWidth={1.75} className={refreshing ? "animate-spin" : ""} />
            Recount usage
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 mt-3">
          {tabs.map(t => (
            <button
              key={t.value}
              type="button"
              onClick={() => setFilter(t.value)}
              className={`h-8 px-3 rounded-pill text-[12.5px] font-bold border ${
                filter === t.value
                  ? "bg-ink-900 text-white border-ink-900"
                  : "bg-white text-ink-700 border-ink-200 hover:bg-ink-100"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <p className="text-[12px] text-ink-500 mt-3 max-w-3xl">
          {stats.rated} of {stats.total} codes have a rate set. A code with no rate of its own inherits one from its
          parent heading, or from the chapter defaults under Finance. Rates shown here are for reference on the
          product form and invoices — they do not change what a customer is charged at checkout.
        </p>
      </section>

      {stats.unknown_codes.length > 0 && (
        <section className="bg-warning-50 border border-warning-100 rounded-xl p-4">
          <h2 className="font-display font-extrabold text-sm">
            {stats.unknown_codes.length} code{stats.unknown_codes.length === 1 ? "" : "s"} in use are not real HSN codes
          </h2>
          <p className="text-[12.5px] text-ink-700 mt-1 max-w-3xl">
            These were typed into listings before the picker existed — the form only checked for 4–8 digits. Each one
            needs fixing on the listing itself; they will never resolve to a description or a rate.
          </p>
          <ul className="flex flex-wrap gap-1.5 mt-2.5">
            {stats.unknown_codes.map(u => (
              <li
                key={u.code}
                className="font-mono text-[12px] bg-white border border-warning-100 rounded px-2 py-1"
                title={`${u.listings} listing${u.listings === 1 ? "" : "s"}`}
              >
                {u.code}
                <span className="text-ink-500 font-ui"> ×{u.listings}</span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setShowFixer(v => !v)}
            className="mt-3 h-9 px-3.5 rounded-md bg-ink-900 text-white text-[13px] font-bold hover:bg-ink-700"
          >
            {showFixer ? "Hide" : "Fix these listings"}
          </button>
        </section>
      )}

      {showFixer && (
        <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
          <InvalidHsnFixer />
        </section>
      )}

      {error && (
        <p className="bg-danger-50 border border-danger-100 text-danger-700 text-[13px] font-semibold rounded-md px-3.5 py-2.5">
          {error}
        </p>
      )}

      <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
        {loading && rows.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-ink-500">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-ink-500">
            No codes match. Try a simpler word, or a different tab.
          </p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {rows.map(row => (
              <HsnRow
                key={row.code}
                row={row}
                saving={savingCode === row.code}
                saved={savedCode === row.code}
                onSave={patch => save(row.code, patch)}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function HsnRow({
  row,
  saving,
  saved,
  onSave
}: {
  row: HsnSearchRow;
  saving: boolean;
  saved: boolean;
  onSave: (patch: { gst_rate_pct: number | null; rate_note: string | null; keywords: string | null }) => void;
}) {
  const [rate, setRate] = useState(row.gst_rate_pct == null ? "" : String(row.gst_rate_pct));
  const [note, setNote] = useState(row.rate_note ?? "");
  const [keywords, setKeywords] = useState(row.keywords ?? "");

  // Re-sync when the list reloads under us (search, filter, or a save).
  useEffect(() => {
    setRate(row.gst_rate_pct == null ? "" : String(row.gst_rate_pct));
    setNote(row.rate_note ?? "");
    setKeywords(row.keywords ?? "");
  }, [row.code, row.gst_rate_pct, row.rate_note, row.keywords]);

  const dirty =
    rate !== (row.gst_rate_pct == null ? "" : String(row.gst_rate_pct)) ||
    note !== (row.rate_note ?? "") ||
    keywords !== (row.keywords ?? "");

  const inherited = row.gst_rate_pct == null && row.effective_rate_pct != null;

  return (
    <li className="px-4 md:px-5 py-3.5">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="font-mono text-[13px] font-bold">{row.code}</span>
        {row.kind === "sac" && (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-pill bg-ink-100 text-ink-600">SAC</span>
        )}
        {row.usage_count > 0 && (
          <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-pill bg-success-50 text-success-700">
            {row.usage_count} listing{row.usage_count === 1 ? "" : "s"}
          </span>
        )}
        {inherited && <span className="text-[11px] text-ink-500">{describeRateSource(row)}</span>}
        {row.effective_rate_pct == null && <span className="text-[11px] text-ink-400">no rate anywhere</span>}
      </div>
      <p className="text-[12.5px] text-ink-600 mt-1">{row.description}</p>
      {row.parent_description && row.parent_description !== row.description && (
        <p className="text-[11.5px] text-ink-500">under: {row.parent_description}</p>
      )}

      <div className="grid sm:grid-cols-[110px_1fr_1fr_auto] gap-2.5 mt-2.5 items-end">
        <label className="block">
          <span className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">GST %</span>
          <input
            value={rate}
            onChange={e => setRate(e.target.value.replace(/[^\d.]/g, "").slice(0, 6))}
            inputMode="decimal"
            placeholder={inherited ? String(row.effective_rate_pct) : "not set"}
            className="mt-1 w-full h-9 px-2.5 rounded-md border border-ink-200 text-sm outline-none focus:border-orange-500"
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">Rate note</span>
          <input
            value={note}
            onChange={e => setNote(e.target.value.slice(0, 200))}
            placeholder="e.g. 5% up to ₹1000, 12% above"
            className="mt-1 w-full h-9 px-2.5 rounded-md border border-ink-200 text-sm outline-none focus:border-orange-500"
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">Search keywords</span>
          <input
            value={keywords}
            onChange={e => setKeywords(e.target.value.slice(0, 400))}
            placeholder="words sellers would type — saree, cotton"
            className="mt-1 w-full h-9 px-2.5 rounded-md border border-ink-200 text-sm outline-none focus:border-orange-500"
          />
        </label>
        <button
          type="button"
          onClick={() => onSave({ gst_rate_pct: rate.trim() === "" ? null : Number(rate), rate_note: note.trim() || null, keywords: keywords.trim() || null })}
          disabled={!dirty || saving}
          className="h-9 px-3.5 rounded-md bg-orange-500 text-white text-[13px] font-bold hover:bg-orange-600 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {saving ? "Saving…" : saved ? "Saved" : "Save"}
        </button>
      </div>
    </li>
  );
}
