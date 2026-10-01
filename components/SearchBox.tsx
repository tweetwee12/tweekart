"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Camera, Search, TrendingUp, Tag, Clock, X } from "lucide-react";
import { PhotoSearchModal } from "@/features/image-search/components/PhotoSearchModal";
import { rupees } from "@/lib/format";
import { TypewriterPlaceholder } from "@/components/TypewriterPlaceholder";
import { SEARCH_HINT_WORDS } from "@/lib/search-hints";
import type { SearchSuggestions } from "@/features/search/suggest";

type FlatItem = { href: string; term?: string };

/**
 * What the search bar types out when the box is empty. Broad category words a
 * shopper recognises, not model numbers — the hint's job is to say what can be
 * searched here, and these are the categories the storefront actually sells.
 */
const HINT_WORDS = SEARCH_HINT_WORDS;

const EMPTY: SearchSuggestions = { keywords: [], products: [], categories: [], brands: [] };
/** Search by photo (features/image-search): build-time switch, off unless set. */
const PHOTO_SEARCH = process.env.NEXT_PUBLIC_IMAGE_SEARCH_ENABLED === "1";
const RECENT_KEY = "tk_recent_searches";
const MAX_RECENT = 8;

function loadRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === "string").slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

// Reuse the anonymous per-tab id the traffic tracker sets, so search logs can be
// deduped by session later; not PII.
function sessionId(): string {
  try {
    let v = sessionStorage.getItem("tk_sid");
    if (!v) {
      v = crypto.randomUUID();
      sessionStorage.setItem("tk_sid", v);
    }
    return v;
  } catch {
    return "";
  }
}

export function SearchBox() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [data, setData] = useState<SearchSuggestions>(EMPTY);
  const [open, setOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [recent, setRecent] = useState<string[]>([]);
  const [trending, setTrending] = useState<string[]>([]);
  const boxRef = useRef<HTMLDivElement>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const trendingLoaded = useRef(false);

  const trimmed = q.trim();
  const suggestMode = trimmed.length >= 2;

  const [mounted, setMounted] = useState(false);

  useEffect(() => setRecent(loadRecent()), []);
  useEffect(() => setMounted(true), []);

  // Flat navigable list (suggest mode), in the visual order rendered below.
  const flat: FlatItem[] = [];
  if (trimmed) flat.push({ href: `/products?q=${encodeURIComponent(trimmed)}`, term: trimmed });
  data.keywords.forEach(k => flat.push({ href: `/products?q=${encodeURIComponent(k)}`, term: k }));
  data.products.forEach(p => flat.push({ href: `/products/${p.slug}`, term: trimmed }));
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

  function loadTrending() {
    if (trendingLoaded.current) return;
    trendingLoaded.current = true;
    fetch("/api/search/trending")
      .then(r => r.json())
      .then((json: { terms?: string[] }) => setTrending(json?.terms ?? []))
      .catch(() => {});
  }

  // Record an executed search: persist to recent history + beacon it for trending.
  function noteTerm(termRaw: string) {
    const term = termRaw.trim();
    if (term.length < 2) return;
    setRecent(prev => {
      const next = [term, ...prev.filter(t => t.toLowerCase() !== term.toLowerCase())].slice(0, MAX_RECENT);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
    try {
      const body = JSON.stringify({ term, session_id: sessionId() });
      const blob = new Blob([body], { type: "application/json" });
      if (!navigator.sendBeacon?.("/api/search/track", blob)) {
        fetch("/api/search/track", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
      }
    } catch {
      /* ignore */
    }
  }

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

  function runSearch(term: string) {
    noteTerm(term);
    go(`/products?q=${encodeURIComponent(term.trim())}`);
  }

  function clearRecent() {
    setRecent([]);
    try {
      localStorage.removeItem(RECENT_KEY);
    } catch {
      /* ignore */
    }
  }

  function removeRecent(term: string) {
    setRecent(prev => {
      const next = prev.filter(t => t !== term);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (suggestMode && active >= 0 && flat[active]) {
      const item = flat[active];
      if (item.term) noteTerm(item.term); // keyword / "search for …" / product rows
      return go(item.href);
    }
    if (trimmed) return runSearch(trimmed);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (!suggestMode) return;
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

  const showSuggest = open && suggestMode;
  const showEmpty = open && !suggestMode && (recent.length > 0 || trending.length > 0);
  // The animated hint replaces the native placeholder only once it is on
  // screen: before hydration (and with JS off) the input still shows its own
  // plain placeholder, so the box is never unlabelled.
  const showHint = mounted && q.length === 0;
  let idx = 0; // running index aligned with `flat` for highlight (suggest mode)

  return (
    <div ref={boxRef} className="order-3 md:order-2 w-full md:w-auto md:basis-[560px] md:shrink relative">
      {/* tk-search-glow paints the travelling orange beam on the pill's border
          (globals.css). It lives on the form because that box is exactly the
          input's box, so the ring lands on the border rather than beside it. */}
      <form onSubmit={onSubmit} role="search" className="tk-search-glow relative rounded-pill">
        <Search size={16} strokeWidth={1.75} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-500 pointer-events-none" />
        <input
          type="search"
          name="q"
          value={q}
          autoComplete="off"
          onChange={e => onChange(e.target.value)}
          onFocus={() => {
            loadTrending();
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
          placeholder="Search for clothing, kurti, t-shirt…"
          aria-label="Search products"
          aria-expanded={showSuggest || showEmpty}
          role="combobox"
          aria-controls="search-suggestions"
          className={`w-full h-10 md:h-11 pl-10 ${PHOTO_SEARCH ? "pr-12" : "pr-4"} rounded-pill border border-ink-200 bg-[var(--bg-page)] text-sm font-ui outline-none focus:bg-white focus:border-orange-500 transition-colors ${
            showHint ? "placeholder:text-transparent" : ""
          }`}
        />
        {showHint && (
          <TypewriterPlaceholder
            prefix="Search for "
            words={HINT_WORDS}
            className={`left-10 ${PHOTO_SEARCH ? "right-12" : "right-4"} top-1/2 -translate-y-1/2 text-sm font-ui text-ink-400`}
          />
        )}
        {PHOTO_SEARCH && (
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setPhotoOpen(true);
            }}
            aria-label="Search by photo"
            title="Search by photo"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 md:w-9 md:h-9 rounded-full grid place-items-center text-ink-600 hover:text-orange-600 hover:bg-orange-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
          >
            <Camera size={18} strokeWidth={1.75} />
          </button>
        )}
      </form>
      {PHOTO_SEARCH && <PhotoSearchModal open={photoOpen} onClose={() => setPhotoOpen(false)} />}

      {(showSuggest || showEmpty) && (
        <div
          id="search-suggestions"
          className="absolute z-50 mt-2 left-0 right-0 bg-white border border-ink-200 rounded-xl shadow-lg overflow-hidden max-h-[70vh] overflow-y-auto"
        >
          {/* ---------------- Empty state: recent + trending ---------------- */}
          {showEmpty && (
            <div className="py-1">
              {recent.length > 0 && (
                <div className="px-4 pt-2 pb-1">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-ink-400">Recent searches</span>
                    <button type="button" onMouseDown={e => e.preventDefault()} onClick={clearRecent} className="text-[11px] font-semibold text-ink-500 hover:text-orange-600">
                      Clear
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {recent.map(t => (
                      <span key={t} className="inline-flex items-center rounded-pill border border-ink-200 bg-white text-[13px] text-ink-800 hover:border-orange-500">
                        <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => runSearch(t)} className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1.5">
                          <Clock size={13} className="text-ink-400 shrink-0" />
                          {t}
                        </button>
                        <button type="button" aria-label={`Remove ${t}`} onMouseDown={e => e.preventDefault()} onClick={() => removeRecent(t)} className="pr-2 pl-0.5 py-1.5 text-ink-400 hover:text-danger-600">
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {trending.length > 0 && (
                <div className="px-4 pt-2 pb-2.5">
                  <div className="flex items-center gap-1.5 mb-1.5 text-[11px] font-bold uppercase tracking-wide text-ink-400">
                    <TrendingUp size={13} className="text-orange-500" />
                    Trending
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {trending.map(t => (
                      <button
                        key={t}
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => runSearch(t)}
                        className="inline-flex items-center gap-1.5 rounded-pill bg-orange-50 text-orange-700 text-[13px] font-medium px-3 py-1.5 hover:bg-orange-100"
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ---------------- Suggest state: typeahead ---------------- */}
          {showSuggest && (
            <>
              {(() => {
                const i = idx++;
                const on = i === active;
                return (
                  <button
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => runSearch(trimmed)}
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

              {data.keywords.length > 0 && (
                <div className="border-t border-ink-100 py-1">
                  {data.keywords.map(k => {
                    const i = idx++;
                    const on = i === active;
                    return (
                      <button
                        key={`k-${k}`}
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => runSearch(k)}
                        onMouseEnter={() => setActive(i)}
                        className={`w-full flex items-center gap-3 px-4 py-2 text-left text-sm ${on ? "bg-orange-50" : "hover:bg-ink-50"}`}
                      >
                        <Search size={15} className="text-ink-400 shrink-0" />
                        <span className="text-ink-800 truncate">{k}</span>
                      </button>
                    );
                  })}
                </div>
              )}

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
                        onClick={() => {
                          noteTerm(trimmed);
                          go(`/products/${p.slug}`);
                        }}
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
            </>
          )}
        </div>
      )}
    </div>
  );
}
