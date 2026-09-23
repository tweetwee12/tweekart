"use client";
import { useEffect, useRef, useState } from "react";
import { Search, Check } from "lucide-react";
import { describeRateSource, type HsnSearchRow } from "@/features/hsn/types";

type Resolved =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "found"; row: HsnSearchRow }
  | { status: "unknown" };

/**
 * HSN picker for the seller and admin product forms.
 *
 * Sellers do not know HSN codes — they know what they sell. So this searches
 * the CBIC master (migration 076) by **keyword or code**: type "saree" or
 * "84713010" and pick from the results. The old field accepted digits only and
 * could at best confirm a code you already knew, which meant most listings got
 * a guessed number (29 of them are not valid HSN at all).
 *
 * The chosen code's description and GST rate are shown, with where the rate
 * came from — its own row, a parent heading, or the chapter default. An unknown
 * rate says so; it never shows 0%, because 0% is a real GST rate.
 *
 * Only the code is stored. The description is form-only and never persisted,
 * so it can never reach a customer-facing page.
 */
export function HsnCodeField({
  value,
  onChange,
  hasError
}: {
  value: string;
  onChange: (v: string) => void;
  hasError: boolean;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<HsnSearchRow[]>([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [resolved, setResolved] = useState<Resolved>({ status: "idle" });
  const [highlight, setHighlight] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Describe whatever code the form currently holds — including one typed
  // straight in, or loaded from an existing listing.
  useEffect(() => {
    const code = value.trim();
    if (!/^\d{2,8}$/.test(code)) {
      setResolved({ status: "idle" });
      return;
    }
    let cancelled = false;
    setResolved({ status: "loading" });
    fetch(`/api/hsn/lookup?code=${encodeURIComponent(code)}`)
      .then(r => r.json())
      .then((res: { ok: boolean; description?: string } & Partial<HsnSearchRow> & { typical_gst_rate_pct?: number | null }) => {
        if (cancelled) return;
        if (res.ok && res.description) {
          setResolved({
            status: "found",
            row: {
              code,
              kind: res.kind ?? "hsn",
              description: res.description,
              parent_description: res.parent_description ?? null,
              keywords: null,
              digits: code.length,
              usage_count: res.usage_count ?? 0,
              gst_rate_pct: null,
              rate_note: res.rate_note ?? null,
              effective_rate_pct: res.typical_gst_rate_pct ?? null,
              rate_source: res.rate_source ?? null
            }
          });
        } else {
          setResolved({ status: "unknown" });
        }
      })
      .catch(() => !cancelled && setResolved({ status: "idle" }));
    return () => {
      cancelled = true;
    };
  }, [value]);

  // Debounced search. 250ms is short enough to feel live and long enough that
  // a typed word is one request, not six.
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    timer.current = setTimeout(() => {
      fetch(`/api/hsn/search?q=${encodeURIComponent(q)}&limit=12`)
        .then(r => r.json())
        .then((res: { ok: boolean; items?: HsnSearchRow[] }) => {
          setResults(res.ok ? (res.items ?? []) : []);
          setHighlight(0);
        })
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }, 250);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [query]);

  // Click-away closes the list.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function choose(row: HsnSearchRow) {
    onChange(row.code);
    setQuery("");
    setResults([]);
    setOpen(false);
  }

  const rateLine =
    resolved.status === "found" ? describeRateSource(resolved.row) : null;

  return (
    <div ref={boxRef} className="relative">
      <div className="relative">
        <Search
          size={15}
          strokeWidth={1.75}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400 pointer-events-none"
        />
        <input
          value={query}
          onChange={e => {
            setQuery(e.target.value);
            setOpen(true);
            // Typing digits is also a valid way to set the code directly, so
            // keep the form in step with a full code as it is typed.
            const digits = e.target.value.replace(/\D/g, "");
            if (digits && digits === e.target.value.trim() && digits.length >= 4) onChange(digits.slice(0, 8));
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={e => {
            if (!open || results.length === 0) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setHighlight(h => Math.min(h + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setHighlight(h => Math.max(h - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              choose(results[highlight]);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
          placeholder={value ? "Search again to change" : "Search what you sell — e.g. saree, mouse, 8471"}
          aria-label="Search HSN codes"
          className={`w-full h-10 pl-9 pr-3 rounded-md border text-sm font-ui outline-none focus:border-orange-500 ${
            hasError ? "border-danger-500" : "border-ink-200"
          }`}
        />
      </div>

      {open && query.trim().length >= 2 && (
        <ul
          role="listbox"
          className="absolute z-20 left-0 right-0 mt-1 max-h-72 overflow-y-auto bg-white border border-ink-200 rounded-md shadow-pop"
        >
          {searching && results.length === 0 && (
            <li className="px-3 py-2.5 text-[13px] text-ink-500">Searching…</li>
          )}
          {!searching && results.length === 0 && (
            <li className="px-3 py-2.5 text-[13px] text-ink-500">
              No HSN code matches that. Try a simpler word, or type the code if you know it.
            </li>
          )}
          {results.map((r, i) => (
            <li key={r.code}>
              <button
                type="button"
                role="option"
                aria-selected={i === highlight}
                onMouseEnter={() => setHighlight(i)}
                onClick={() => choose(r)}
                className={`w-full text-left px-3 py-2 border-b border-ink-100 last:border-0 ${
                  i === highlight ? "bg-orange-50" : "bg-white"
                }`}
              >
                <span className="flex items-baseline gap-2">
                  <span className="font-mono text-[12.5px] font-bold text-ink-900">{r.code}</span>
                  {r.effective_rate_pct != null && (
                    <span className="text-[11px] font-bold text-ink-600">{r.effective_rate_pct}% GST</span>
                  )}
                  {r.usage_count > 0 && (
                    <span className="text-[11px] text-ink-500">
                      used by {r.usage_count} listing{r.usage_count === 1 ? "" : "s"}
                    </span>
                  )}
                  {r.kind === "sac" && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-pill bg-ink-100 text-ink-600">SAC</span>
                  )}
                </span>
                <span className="block text-[12px] text-ink-600 mt-0.5 line-clamp-2">{r.description}</span>
                {r.parent_description && r.parent_description !== r.description && (
                  <span className="block text-[11px] text-ink-500 mt-0.5 line-clamp-1">
                    under: {r.parent_description}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* What the form will actually save. */}
      {value.trim() !== "" && (
        <div className="mt-2 flex items-start gap-2 bg-ink-50 border border-ink-200 rounded-md px-3 py-2">
          <Check size={14} strokeWidth={2.25} className="text-success-700 mt-0.5 shrink-0" />
          <div className="min-w-0">
            {/* Clamped: official descriptions run to 40+ words and would
                otherwise push the rest of the form off the screen. */}
            <p className="text-[13px] line-clamp-3">
              <span className="font-mono font-bold">{value.trim()}</span>
              {resolved.status === "found" && <span className="text-ink-600"> · {resolved.row.description}</span>}
            </p>
            {resolved.status === "found" &&
              resolved.row.parent_description &&
              resolved.row.parent_description !== resolved.row.description && (
                <p className="text-[11.5px] text-ink-500 mt-0.5 line-clamp-1">
                  under: {resolved.row.parent_description}
                </p>
              )}
            {resolved.status === "loading" && <p className="text-[12px] text-ink-500 mt-0.5">Checking…</p>}
            {resolved.status === "unknown" && (
              <p className="text-[12px] text-warning-700 mt-0.5 font-semibold">
                Not a code in the official HSN list — search above and pick one instead.
              </p>
            )}
            {rateLine && <p className="text-[12px] text-ink-600 mt-0.5">{rateLine}</p>}
            {resolved.status === "found" && resolved.row.effective_rate_pct == null && (
              <p className="text-[12px] text-ink-500 mt-0.5">GST rate not recorded for this code yet.</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              onChange("");
              setQuery("");
            }}
            className="ml-auto text-[12px] font-bold text-ink-500 hover:text-danger-700 shrink-0"
          >
            Clear
          </button>
        </div>
      )}
    </div>
  );
}
