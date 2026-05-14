"use client";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useCallback } from "react";

const BRANDS = ["Apple", "Samsung", "Lenovo", "Sony", "Dell", "HP", "boAt"];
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

export function FilterRail() {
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

  function setRange(key: "priceMin" | "priceMax", val: string) {
    setParams(sp => {
      if (val) sp.set(key, val);
      else sp.delete(key);
    });
  }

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

  return (
    <aside className="w-60 shrink-0">
      <div className="bg-white border border-ink-200 rounded-lg px-4">
        <Section label="Price">
          <div className="flex gap-2">
            <input
              type="number"
              inputMode="numeric"
              placeholder="Min"
              defaultValue={getSingle("priceMin")}
              onBlur={e => setRange("priceMin", e.target.value)}
              className="flex-1 h-9 border border-ink-200 rounded px-2.5 text-sm font-ui outline-none"
            />
            <input
              type="number"
              inputMode="numeric"
              placeholder="Max"
              defaultValue={getSingle("priceMax")}
              onBlur={e => setRange("priceMax", e.target.value)}
              className="flex-1 h-9 border border-ink-200 rounded px-2.5 text-sm font-ui outline-none"
            />
          </div>
        </Section>
        <Section label="Condition">
          {CONDITIONS.map(c => (
            <Check key={c.value} name={c.label} k="condition" val={c.value} />
          ))}
        </Section>
        <Section label="Brand">
          {BRANDS.map(b => (
            <Check key={b} name={b} k="brand" val={b} />
          ))}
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
