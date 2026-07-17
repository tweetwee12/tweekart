"use client";
import { Search } from "lucide-react";
import { useUrlFilters } from "./useUrlFilters";

const STATUSES = [
  ["all", "All statuses"],
  ["placed", "Placed"],
  ["confirmed", "Confirmed"],
  ["packed", "Packed"],
  ["shipped", "Shipped"],
  ["delivered", "Delivered"],
  ["cancelled", "Cancelled"]
] as const;

// Search submits on Enter; status and the date range apply on change. All write
// to the URL, which re-renders the server page with new results.
export function OrdersToolbar() {
  const { get, setParams } = useUrlFilters();

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
        <form
          className="relative flex-1 min-w-0"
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
            placeholder="Search by order number or product"
            aria-label="Search by order number or product"
            className="w-full h-10 pl-9 pr-3 rounded-md border border-ink-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </form>
        <select
          value={get("status") || "all"}
          onChange={e => setParams({ status: e.target.value })}
          aria-label="Filter by status"
          className="h-10 px-3 rounded-md border border-ink-200 text-sm font-semibold text-ink-700 bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
        >
          {STATUSES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex items-center gap-2 text-[13px] text-ink-600">
        <label className="flex items-center gap-1.5">
          <span className="font-semibold">From</span>
          <input
            type="date"
            value={get("from")}
            max={get("to") || undefined}
            onChange={e => setParams({ from: e.target.value || null })}
            aria-label="From date"
            className="h-9 px-2 rounded-md border border-ink-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </label>
        <label className="flex items-center gap-1.5">
          <span className="font-semibold">To</span>
          <input
            type="date"
            value={get("to")}
            min={get("from") || undefined}
            onChange={e => setParams({ to: e.target.value || null })}
            aria-label="To date"
            className="h-9 px-2 rounded-md border border-ink-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </label>
        {(get("from") || get("to")) && (
          <button
            type="button"
            onClick={() => setParams({ from: null, to: null })}
            className="h-9 px-2 text-ink-500 font-semibold hover:text-ink-800"
          >
            Clear dates
          </button>
        )}
      </div>
    </div>
  );
}
