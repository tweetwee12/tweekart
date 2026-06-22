"use client";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { SlidersHorizontal, ArrowDownUp, X, Check } from "lucide-react";
import { SORT_OPTIONS } from "../sort-labels";
import { FilterControls } from "./FilterControls";

type Facet = { slug: string; name: string };

const FACET_KEYS = ["brand", "processor", "condition", "priceMin", "priceMax"] as const;

// App-style listing controls for mobile: a sticky bottom bar with Sort and
// Filter, each opening a bottom sheet. Desktop uses the FilterRail + header sort.
export function MobileFilterBar({
  categories,
  brands,
  sort
}: {
  categories: Facet[];
  brands: Facet[];
  sort: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState<null | "sort" | "filter">(null);

  // Lock background scroll while a sheet is open.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const activeCount = FACET_KEYS.reduce((n, k) => n + searchParams.getAll(k).length, 0);

  function chooseSort(value: string) {
    const sp = new URLSearchParams(searchParams.toString());
    sp.set("sort", value);
    sp.delete("page");
    router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
    setOpen(null);
  }

  function clearFilters() {
    const sp = new URLSearchParams(searchParams.toString());
    FACET_KEYS.forEach(k => sp.delete(k));
    sp.delete("page");
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  return (
    <>
      {/* Sticky bottom action bar */}
      <div
        className="md:hidden fixed inset-x-0 bottom-0 z-40 grid grid-cols-2 bg-white border-t border-ink-200 shadow-[0_-4px_16px_rgba(14,33,49,0.06)]"
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
      >
        <button
          type="button"
          onClick={() => setOpen("sort")}
          className="flex items-center justify-center gap-2 h-13 py-3.5 text-sm font-semibold text-ink-800 border-r border-ink-200"
        >
          <ArrowDownUp size={17} strokeWidth={1.75} />
          Sort
        </button>
        <button
          type="button"
          onClick={() => setOpen("filter")}
          className="flex items-center justify-center gap-2 h-13 py-3.5 text-sm font-semibold text-ink-800"
        >
          <SlidersHorizontal size={17} strokeWidth={1.75} />
          Filter
          {activeCount > 0 && (
            <span className="ml-0.5 min-w-5 h-5 px-1.5 inline-flex items-center justify-center rounded-pill bg-orange-500 text-white text-[11px] font-bold tabular-nums">
              {activeCount}
            </span>
          )}
        </button>
      </div>

      {/* Bottom sheet */}
      {open && (
        <div className="md:hidden fixed inset-0 z-50" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-navy-900/40" onClick={() => setOpen(null)} />
          <div className="absolute inset-x-0 bottom-0 bg-white rounded-t-2xl max-h-[82vh] flex flex-col animate-[tk-sheet_.22s_ease-out]">
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-ink-100">
              <h2 className="font-display font-extrabold text-base">{open === "sort" ? "Sort by" : "Filters"}</h2>
              <button type="button" onClick={() => setOpen(null)} aria-label="Close" className="p-1 -mr-1 text-ink-500">
                <X size={20} strokeWidth={1.75} />
              </button>
            </div>

            {open === "sort" ? (
              <div className="overflow-y-auto px-2 py-1">
                {SORT_OPTIONS.map(o => {
                  const active = o.value === sort;
                  return (
                    <button
                      key={o.value}
                      type="button"
                      onClick={() => chooseSort(o.value)}
                      className={`w-full flex items-center justify-between px-3 py-3 rounded-md text-sm ${
                        active ? "font-bold text-orange-600" : "text-ink-800"
                      }`}
                    >
                      {o.label}
                      {active && <Check size={18} strokeWidth={2} />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <>
                <div className="overflow-y-auto px-4 grow">
                  <FilterControls categories={categories} brands={brands} />
                </div>
                <div className="flex items-center gap-3 px-4 py-3 border-t border-ink-100">
                  <button
                    type="button"
                    onClick={clearFilters}
                    disabled={activeCount === 0}
                    className="flex-1 h-11 rounded-md border border-ink-300 text-sm font-semibold text-ink-700 disabled:opacity-40 transition-colors"
                  >
                    Clear all
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpen(null)}
                    className="flex-1 h-11 rounded-md bg-orange-500 text-white text-sm font-semibold hover:bg-orange-600 transition-colors"
                  >
                    Show results
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
