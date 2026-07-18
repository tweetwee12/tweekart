"use client";
import { Search } from "lucide-react";
import { useUrlFilters } from "./useUrlFilters";
import type { InventoryStockFilter, InventorySort } from "../types";

const TABS: { key: InventoryStockFilter; label: string; tone?: "warn" | "danger" }[] = [
  { key: "all", label: "All stock" },
  { key: "low", label: "Low stock", tone: "warn" },
  { key: "out", label: "Out of stock", tone: "danger" }
];

const SORTS: { key: InventorySort; label: string }[] = [
  { key: "stock_asc", label: "Stock: low to high" },
  { key: "stock_desc", label: "Stock: high to low" },
  { key: "name", label: "Name: A to Z" },
  { key: "price_desc", label: "Price: high to low" }
];

const control = "h-10 px-3 rounded-md border border-ink-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-500";

export function InventoryControls({
  counts,
  categories
}: {
  counts: { all: number; low: number; out: number };
  categories: string[];
}) {
  const { get, setParams } = useUrlFilters();
  const activeStock = (get("stock") || "all") as InventoryStockFilter;
  const activeSort = (get("sort") || "stock_asc") as InventorySort;

  const countFor = (k: InventoryStockFilter) => (k === "low" ? counts.low : k === "out" ? counts.out : counts.all);
  const badgeTone = (tone?: "warn" | "danger") =>
    tone === "danger" ? "bg-danger-50 text-danger-700" : tone === "warn" ? "bg-warning-50 text-warning-700" : "bg-ink-100 text-ink-600";

  return (
    <div className="space-y-3">
      {/* Search */}
      <form
        className="relative sm:max-w-sm sm:ml-auto"
        onSubmit={e => {
          e.preventDefault();
          const value = new FormData(e.currentTarget).get("q");
          setParams({ q: typeof value === "string" ? value.trim() : null });
        }}
      >
        <Search size={16} strokeWidth={1.75} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
        <input
          type="search"
          name="q"
          defaultValue={get("q")}
          key={get("q")}
          placeholder="Search by product or SKU"
          aria-label="Search inventory by product or SKU"
          className="w-full h-10 pl-9 pr-3 rounded-md border border-ink-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
        />
      </form>

      {/* Stock status tabs */}
      <div className="flex gap-1 border-b border-ink-200 overflow-x-auto" role="tablist" aria-label="Stock status">
        {TABS.map(t => {
          const active = activeStock === t.key;
          const n = countFor(t.key);
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setParams({ stock: t.key === "all" ? null : t.key })}
              className={`shrink-0 -mb-px inline-flex items-center gap-2 px-3 py-2.5 text-sm font-semibold border-b-2 whitespace-nowrap ${
                active ? "border-orange-500 text-orange-700" : "border-transparent text-ink-600 hover:text-ink-800"
              }`}
            >
              {t.label}
              <span
                className={`text-[11px] font-bold px-1.5 py-0.5 rounded-pill ${
                  n > 0 && t.tone ? badgeTone(t.tone) : "bg-ink-100 text-ink-600"
                }`}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {n}
              </span>
            </button>
          );
        })}
      </div>

      {/* Category filter + sort */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:justify-between">
        <label className="flex items-center gap-2 text-[13px] text-ink-600">
          <span className="font-semibold">Filter by</span>
          <select
            value={get("category")}
            onChange={e => setParams({ category: e.target.value || null })}
            aria-label="Filter by category"
            className={control}
          >
            <option value="">All categories</option>
            {categories.map(c => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-[13px] text-ink-600">
          <span className="font-semibold">Sort by</span>
          <select
            value={activeSort}
            onChange={e => setParams({ sort: e.target.value === "stock_asc" ? null : e.target.value })}
            aria-label="Sort by"
            className={control}
          >
            {SORTS.map(s => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
