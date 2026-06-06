"use client";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useCallback, useState } from "react";

type Facet = { slug: string; name: string };

// Processor has no lookup table — it's a free-text column on products.
// This stays a curated list until/unless a `processors` table exists.
const PROCESSORS = ["Intel Core i5", "Intel Core i7", "Apple M1", "Apple M2", "AMD Ryzen 5", "Snapdragon 8"];
const CONDITIONS: Array<{ value: "new" | "refurbished"; label: string }> = [
  { value: "new", label: "New" },
  { value: "refurbished", label: "Refurbished" }
];

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-4 border-b border-ink-100 last:border-b-0">
      <div className="text-xs font-extrabold tracking-wider uppercase text-ink-600 mb-2.5">{label}</div>
      {children}
    </div>
  );
}

export function FilterRail({ categories, brands }: { categories: Facet[]; brands: Facet[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const getMulti = (key: string) => searchParams.getAll(key);
  const getSingle = (key: string) => searchParams.get(key) ?? "";

  const setParams = useCallback(
    (mutate: (sp: URLSearchParams) => void) => {
      const sp = new URLSearchParams(searchParams.toString());
      sp.delete("page");
      mutate(sp);
      router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
    },
    [router, pathname, searchParams]
  );

  function toggleMulti(key: string, val: string, checked: boolean) {
    setParams(sp => {
      const current = sp.getAll(key).filter(v => v !== val);
      sp.delete(key);
      const next = checked ? [...current, val] : current;
      next.forEach(v => sp.append(key, v));
    });
  }

  // Category is single-select — a product belongs to exactly one category.
  // Categories have clean URLs (/category/<slug>); "All" goes to /products.
  // The active category comes from the path when on a /category/* page, falling
  // back to the legacy ?category= param on /products.
  const categoryMatch = pathname.match(/^\/category\/([^/]+)/);
  const activeCategory = categoryMatch ? decodeURIComponent(categoryMatch[1]) : getSingle("category");
  function selectCategory(slug: string | null) {
    const sp = new URLSearchParams(searchParams.toString());
    sp.delete("page");
    sp.delete("category"); // category now lives in the path, never the query
    const qs = sp.toString();
    const base = slug ? `/category/${slug}` : "/products";
    router.replace(qs ? `${base}?${qs}` : base, { scroll: false });
  }

  // Price range — local state so typing doesn't fire a navigation per keystroke;
  // committed on Apply, on Enter, or on blur.
  const [minVal, setMinVal] = useState(getSingle("priceMin"));
  const [maxVal, setMaxVal] = useState(getSingle("priceMax"));

  const applyPrice = useCallback(() => {
    let lo = minVal.trim();
    let hi = maxVal.trim();
    // Swap if the user entered them backwards.
    if (lo && hi && Number(lo) > Number(hi)) {
      [lo, hi] = [hi, lo];
      setMinVal(lo);
      setMaxVal(hi);
    }
    setParams(sp => {
      if (lo) sp.set("priceMin", lo);
      else sp.delete("priceMin");
      if (hi) sp.set("priceMax", hi);
      else sp.delete("priceMax");
    });
  }, [minVal, maxVal, setParams]);

  const priceDirty = minVal.trim() !== getSingle("priceMin") || maxVal.trim() !== getSingle("priceMax");

  const Check = ({ name, k, val }: { name: string; k: string; val: string }) => (
    <label className="flex items-center gap-2.5 py-1 cursor-pointer text-sm">
      <input
        type="checkbox"
        checked={getMulti(k).includes(val)}
        onChange={e => toggleMulti(k, val, e.target.checked)}
        className="w-4 h-4 accent-[var(--tk-orange-500)]"
      />
      <span className="flex-1">{name}</span>
    </label>
  );

  const priceInput = "flex-1 w-full h-9 border border-ink-200 rounded px-2.5 text-sm font-ui outline-none focus:border-orange-500 transition-colors";

  return (
    <aside className="hidden md:block w-60 shrink-0">
      <div className="bg-white border border-ink-200 rounded-lg px-4">
        <Section label="Category">
          <div className="flex flex-col">
            <button
              type="button"
              onClick={() => selectCategory(null)}
              className={`text-left text-sm py-1 ${
                activeCategory === "" ? "font-bold text-orange-600" : "text-ink-700 hover:text-orange-600"
              }`}
            >
              All categories
            </button>
            {categories.map(c => (
              <button
                key={c.slug}
                type="button"
                onClick={() => selectCategory(c.slug)}
                className={`text-left text-sm py-1 ${
                  activeCategory === c.slug
                    ? "font-bold text-orange-600"
                    : "text-ink-700 hover:text-orange-600"
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
        </Section>

        <Section label="Price">
          <div className="flex items-center gap-2">
            <input
              type="number"
              inputMode="numeric"
              min={0}
              placeholder="Min"
              value={minVal}
              onChange={e => setMinVal(e.target.value)}
              onBlur={applyPrice}
              onKeyDown={e => e.key === "Enter" && applyPrice()}
              className={priceInput}
              aria-label="Minimum price"
            />
            <span className="text-ink-400 text-sm">–</span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              placeholder="Max"
              value={maxVal}
              onChange={e => setMaxVal(e.target.value)}
              onBlur={applyPrice}
              onKeyDown={e => e.key === "Enter" && applyPrice()}
              className={priceInput}
              aria-label="Maximum price"
            />
          </div>
          <button
            type="button"
            onClick={applyPrice}
            disabled={!priceDirty}
            className="mt-2 w-full h-8 rounded-md bg-orange-500 text-white text-[13px] font-bold hover:bg-orange-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            Apply price
          </button>
        </Section>

        <Section label="Condition">
          {CONDITIONS.map(c => (
            <Check key={c.value} name={c.label} k="condition" val={c.value} />
          ))}
        </Section>
        <Section label="Brand">
          {brands.length === 0 ? (
            <p className="text-[13px] text-ink-400">No brands available</p>
          ) : (
            brands.map(b => <Check key={b.slug} name={b.name} k="brand" val={b.slug} />)
          )}
        </Section>
        <Section label="Processor">
          {PROCESSORS.map(p => (
            <Check key={p} name={p} k="processor" val={p} />
          ))}
        </Section>
      </div>
    </aside>
  );
}
