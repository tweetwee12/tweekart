"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Search, ChevronDown } from "lucide-react";

export type SearchableOption = { value: string; label: string };

// Type-to-filter dropdown over a client-side option list (no network call —
// callers already have the full list, e.g. brands passed into ProductForm).
// Used wherever a plain <select> would otherwise force scrolling through a
// long alphabetical list (brand today; any similar reference list later).
export function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = "Search…",
  emptyLabel = "None",
  hasError,
  extraOption
}: {
  options: SearchableOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Label for the "clear selection" row, always shown first. */
  emptyLabel?: string;
  hasError?: boolean;
  /** Extra pinned row rendered last (e.g. admin's "+ Add new brand…"). */
  extraOption?: SearchableOption;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const selected = options.find(o => o.value === value) ?? (extraOption?.value === value ? extraOption : undefined);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = q ? options.filter(o => o.label.toLowerCase().includes(q)) : options;
    return extraOption && (!q || extraOption.label.toLowerCase().includes(q)) ? [...base, extraOption] : base;
  }, [options, query, extraOption]);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  function pick(v: string) {
    onChange(v);
    setOpen(false);
    setQuery("");
    setActive(-1);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter") {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(a => Math.min(a + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(a => Math.max(a - 1, -1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (active >= 0 && filtered[active]) pick(filtered[active].value);
    } else if (e.key === "Escape") {
      setOpen(false);
      setQuery("");
      inputRef.current?.blur();
    }
  }

  return (
    <div ref={boxRef} className="relative">
      <div className="relative">
        <Search size={14} strokeWidth={1.75} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          value={open ? query : selected?.label ?? ""}
          onFocus={() => { setOpen(true); setQuery(""); }}
          onChange={e => { setQuery(e.target.value); setActive(-1); }}
          onKeyDown={onKeyDown}
          placeholder={selected ? selected.label : placeholder}
          className={`w-full h-10 pl-8 pr-8 rounded-md border text-sm font-ui outline-none focus:border-orange-500 ${
            hasError ? "border-danger-500" : "border-ink-200"
          }`}
        />
        <ChevronDown size={14} strokeWidth={1.75} className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-400 pointer-events-none" />
      </div>

      {open && (
        <div id={listId} className="absolute z-50 mt-1 left-0 right-0 bg-white border border-ink-200 rounded-md shadow-lg max-h-64 overflow-y-auto">
          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={() => pick("")}
            className={`w-full text-left px-3 py-2 text-sm ${value === "" ? "bg-orange-50 text-orange-700 font-semibold" : "text-ink-600 hover:bg-ink-50"}`}
          >
            {emptyLabel}
          </button>
          {filtered.length === 0 ? (
            <p className="px-3 py-2 text-sm text-ink-400">No matches</p>
          ) : (
            filtered.map((o, i) => (
              <button
                key={o.value}
                type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={() => pick(o.value)}
                onMouseEnter={() => setActive(i)}
                className={`w-full text-left px-3 py-2 text-sm truncate ${
                  o.value === value ? "bg-orange-50 text-orange-700 font-semibold" : i === active ? "bg-ink-50 text-ink-800" : "text-ink-800"
                }`}
              >
                {o.label}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
