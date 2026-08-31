"use client";
import { Search } from "lucide-react";
import { useUrlFilters } from "./useUrlFilters";

const STATUSES = [
  ["all", "All statuses"],
  ["pending", "Pending review"],
  ["approved", "Approved"],
  ["rejected", "Rejected"]
] as const;

// Search submits on Enter (or the button); the status filter applies on change.
// Both write to the URL, which re-renders the server page with new results.
export function ProductsToolbar() {
  const { get, setParams } = useUrlFilters();

  return (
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
          placeholder="Search products by name"
          aria-label="Search products by name"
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
  );
}
