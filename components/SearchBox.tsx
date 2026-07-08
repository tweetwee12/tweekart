"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Search, TrendingUp, Tag } from "lucide-react";
import { rupees } from "@/lib/format";
import type { SearchSuggestions } from "@/features/search/suggest";

type FlatItem = { href: string };

const EMPTY: SearchSuggestions = { products: [], categories: [], brands: [] };

export function SearchBox() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [data, setData] = useState<SearchSuggestions>(EMPTY);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const boxRef = useRef<HTMLDivElement>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);

  const trimmed = q.trim();

  // Flat navigable list, in the visual order rendered below.
  const flat: FlatItem[] = [];
  if (trimmed) flat.push({ href: `/products?q=${encodeURIComponent(trimmed)}` });
  data.products.forEach(p => flat.push({ href: `/products/${p.slug}` }));
  data.categories.forEach(c => flat.push({ href: `/category/${c.slug}` }));
  data.brands.forEach(b => flat.push({ href: `/products?brand=${encodeURIComponent(b.slug)}` }));

  const fetchSuggest = useCallback((value: string) => {
    const term = value.trim();
    if (term.length < 2) {
      setData(EMPTY);
      return;
    }
    const mine = ++seq.current;
    fetch(`/api/search/suggest?q=${encodeURIComponent(term)}`)
      .then(r => r.json())
      .then((json: SearchSuggestions) => {
        if (mine === seq.current) setData(json ?? EMPTY);
      })
      .catch(() => {
        if (mine === seq.current) setData(EMPTY);
      });
  }, []);

  function onChange(value: string) {
    setQ(value);
    setActive(-1);
    setOpen(true);
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => fetchSuggest(value), 140);
  }

  function go(href: string) {
    setOpen(false);
    setActive(-1);
    router.push(href);
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (active >= 0 && flat[active]) return go(flat[active].href);
    if (trimmed) return go(`/products?q=${encodeURIComponent(trimmed)}`);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive(a => Math.min(a + 1, flat.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(a => Math.max(a - 1, -1));
    } else if (e.key === "Escape") {
      setOpen(false);
      setActive(-1);
    }
  }

  // Close on outside click.
  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const showDropdown = open && trimmed.length >= 2;
  let idx = 0; // running index aligned with `flat` for highlight

  return (
    <div
      ref={boxRef}
      className="order-3 md:order-2 w-full md:w-auto md:basis-[560px] md:shrink relative"
    >
      <form onSubmit={onSubmit} role="search">
        <Search size={16} strokeWidth={1.75} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-500 pointer-events-none" />
        <input
          type="search"
          name="q"
          value={q}
          autoComplete="off"
          onChange={e => onChange(e.target.value)}
          onFocus={() => trimmed.length >= 2 && setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="Search for laptops, phones, audio…"
          aria-label="Search products"
          aria-expanded={showDropdown}
          role="combobox"
          aria-controls="search-suggestions"
          className="w-full h-10 md:h-11 pl-10 pr-4 rounded-pill border border-ink-200 bg-[var(--bg-page)] text-sm font-ui outline-none focus:bg-white focus:border-orange-500 transition-colors"
        />
      </form>

      {showDropdown && (
        <div
          id="search-suggestions"
          className="absolute z-50 mt-2 left-0 right-0 bg-white border border-ink-200 rounded-xl shadow-lg overflow-hidden max-h-[70vh] overflow-y-auto"
        >
          {/* Search-for row */}
          {(() => {
            const i = idx++;
            const on = i === active;
            return (
              <button
                type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={() => go(`/products?q=${encodeURIComponent(trimmed)}`)}
                onMouseEnter={() => setActive(i)}
                className={`w-full flex items-center gap-3 px-4 py-2.5 text-left text-sm ${on ? "bg-orange-50" : "hover:bg-ink-50"}`}
              >
                <Search size={15} className="text-ink-500 shrink-0" />
                <span className="text-ink-800">
                  Search for <span className="font-semibold">&ldquo;{trimmed}&rdquo;</span>
                </span>
              </button>
            );
          })()}

          {data.products.length > 0 && (
            <div className="border-t border-ink-100">
              <p className="px-4 pt-2.5 pb-1 text-[11px] font-bold uppercase tracking-wide text-ink-400">Products</p>
              {data.products.map(p => {
                const i = idx++;
                const on = i === active;
                return (
                  <button
                    key={p.slug}
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => go(`/products/${p.slug}`)}
                    onMouseEnter={() => setActive(i)}
                    className={`w-full flex items-center gap-3 px-4 py-2 text-left ${on ? "bg-orange-50" : "hover:bg-ink-50"}`}
                  >
                    <span className="w-9 h-9 rounded-md border border-ink-100 bg-white overflow-hidden shrink-0 flex items-center justify-center">
                      {p.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.image} alt="" className="w-full h-full object-cover" loading="lazy" />
                      ) : (
                        <Tag size={14} className="text-ink-300" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm text-ink-800 truncate">{p.name}</span>
                      {p.category && <span className="block text-[11px] text-ink-500 truncate">{p.category}</span>}
                    </span>
                    <span className="text-[13px] font-bold text-success-700 shrink-0">{rupees(p.price)}</span>
                  </button>
                );
              })}
            </div>
          )}

          {(data.categories.length > 0 || data.brands.length > 0) && (
            <div className="border-t border-ink-100 py-1">
              {data.categories.map(c => {
                const i = idx++;
                const on = i === active;
                return (
                  <button
                    key={`c-${c.slug}`}
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => go(`/category/${c.slug}`)}
                    onMouseEnter={() => setActive(i)}
                    className={`w-full flex items-center gap-3 px-4 py-2 text-left text-sm ${on ? "bg-orange-50" : "hover:bg-ink-50"}`}
                  >
                    <TrendingUp size={15} className="text-ink-400 shrink-0" />
                    <span className="text-ink-800">{c.name}</span>
                    <span className="text-[11px] text-ink-400 ml-auto">in Categories</span>
                  </button>
                );
              })}
              {data.brands.map(b => {
                const i = idx++;
                const on = i === active;
                return (
                  <button
                    key={`b-${b.slug}`}
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => go(`/products?brand=${encodeURIComponent(b.slug)}`)}
                    onMouseEnter={() => setActive(i)}
                    className={`w-full flex items-center gap-3 px-4 py-2 text-left text-sm ${on ? "bg-orange-50" : "hover:bg-ink-50"}`}
                  >
                    <Tag size={15} className="text-ink-400 shrink-0" />
                    <span className="text-ink-800">{b.name}</span>
                    <span className="text-[11px] text-ink-400 ml-auto">Brand</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
