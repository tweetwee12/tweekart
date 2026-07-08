"use client";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useCallback } from "react";

type Facet = { slug: string; name: string };

export function B2BFilterRail({ brands, categories }: { brands: Facet[]; categories: Facet[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();

  const setParams = useCallback(
    (mutate: (next: URLSearchParams) => void) => {
      const next = new URLSearchParams(sp.toString());
      next.delete("page"); // any filter change resets to the first page
      mutate(next);
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [router, pathname, sp]
  );

  function toggle(key: string, val: string, on: boolean) {
    setParams(next => {
      const cur = next.getAll(key).filter(v => v !== val);
      next.delete(key);
      const list = on ? [...cur, val] : cur;
      list.forEach(v => next.append(key, v));
    });
  }

  function setSingle(key: string, val: string) {
    setParams(next => {
      if (val) next.set(key, val);
      else next.delete(key);
    });
  }

  const Check = ({ label, k, v }: { label: string; k: string; v: string }) => (
    <label className="flex items-center gap-2.5 py-1 cursor-pointer text-sm">
      <input
        type="checkbox"
        checked={sp.getAll(k).includes(v)}
        onChange={e => toggle(k, v, e.target.checked)}
        className="w-4 h-4 accent-[var(--tk-b2b-500)]"
      />
      {label}
    </label>
  );

  return (
    <aside className="bg-white border border-ink-200 rounded-lg p-4 w-56 shrink-0">
      <Section title="Category">
        <select
          value={sp.get("category") ?? ""}
          onChange={e => setSingle("category", e.target.value)}
          className="w-full h-9 px-2 rounded-md border border-ink-200 text-sm font-ui outline-none focus:border-b2b-500"
        >
          <option value="">All categories</option>
          {categories.map(c => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
      </Section>
      <Section title="Brand">
        {brands.length === 0 ? (
          <p className="text-[13px] text-ink-400">No brands</p>
        ) : (
          <div className="max-h-56 overflow-y-auto pr-1 [scrollbar-width:thin]">
            {brands.map(b => (
              <Check key={b.slug} label={b.name} k="brand" v={b.slug} />
            ))}
          </div>
        )}
      </Section>
      <Section title="Condition">
        <Check label="New" k="condition" v="new" />
        <Check label="Refurbished" k="condition" v="refurbished" />
      </Section>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="py-3 border-b border-ink-100 last:border-b-0">
      <div className="text-[12px] font-extrabold uppercase tracking-wider text-ink-600 mb-2">{title}</div>
      {children}
    </div>
  );
}
