"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import { Search } from "lucide-react";
import type { CatalogTemplate } from "../types";

export function TemplatePicker({
  onPick,
  onBack
}: {
  onPick: (t: CatalogTemplate) => void;
  onBack: () => void;
}) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<CatalogTemplate[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      const res = await fetch(`/api/seller/catalog?q=${encodeURIComponent(q)}`);
      const data = await res.json().catch(() => ({ items: [] }));
      if (!cancelled) {
        setItems(data.items ?? []);
        setLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  return (
    <div className="bg-white border border-ink-200 rounded-xl p-6 space-y-4">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} className="text-sm font-bold text-ink-600 hover:text-ink-800">
          &#8592; Back
        </button>
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search products by name"
            className="w-full h-10 pl-9 pr-3 rounded-md border border-ink-200 text-sm outline-none focus:border-orange-500"
          />
        </div>
      </div>

      {loading && items.length === 0 ? (
        <p className="text-sm text-ink-500 py-6 text-center">Searching&#8230;</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-ink-500 py-6 text-center">No products found. Try a different search, or create from scratch.</p>
      ) : (
        <ul className="divide-y divide-ink-100">
          {items.map(t => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => onPick(t)}
                className="w-full flex items-center gap-3 py-2.5 text-left hover:bg-[var(--bg-page)] rounded-md px-2"
              >
                <div className="relative w-11 h-11 rounded-md bg-[var(--bg-page)] border border-ink-100 overflow-hidden shrink-0">
                  {t.images?.[0] && <Image src={t.images[0]} alt="" fill className="object-contain p-1" sizes="44px" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate">{t.name}</div>
                  {t.hsn_code && <div className="text-[11px] text-ink-400 font-mono">HSN {t.hsn_code}</div>}
                </div>
                {t.is_catalog_template && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 uppercase tracking-wider">
                    Catalog
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
