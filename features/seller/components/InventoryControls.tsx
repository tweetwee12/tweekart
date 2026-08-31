"use client";
import { Search } from "lucide-react";
import { useUrlFilters } from "./useUrlFilters";
import { InfoTip } from "./InfoTip";
import { LOW_STOCK_THRESHOLD, type InventoryStockFilter, type InventorySort, type InventoryListingFilter } from "../types";

type Tone = "success" | "warn" | "danger" | "neutral";

const LISTING_TABS: { key: InventoryListingFilter; label: string; tone: Tone; tip?: string }[] = [
  { key: "all", label: "All", tone: "neutral" },
  { key: "active", label: "Active", tone: "success", tip: "Approved and live on the store." },
  { key: "pending", label: "Pending review", tone: "warn", tip: "Submitted and awaiting admin approval. Not selling yet." },
  { key: "rejected", label: "Rejected", tone: "danger", tip: "Not approved. Open the product to see the reason and resubmit." },
  { key: "hidden", label: "Hidden", tone: "neutral", tip: "Approved but taken off sale, so buyers can't see it." }
];

const STOCK_TABS: { key: InventoryStockFilter; label: string; tone: Tone; tip?: string }[] = [
  { key: "all", label: "All stock", tone: "neutral" },
  { key: "out", label: "Out of stock", tone: "danger", tip: "Zero units left. These stop selling immediately." },
  { key: "low", label: "Low stock", tone: "warn", tip: `Fewer than ${LOW_STOCK_THRESHOLD} units left. Restock soon.` }
];

const SORTS: { key: InventorySort; label: string }[] = [
  { key: "stock_asc", label: "Stock: low to high" },
  { key: "stock_desc", label: "Stock: high to low" },
  { key: "name", label: "Name: A to Z" },
  { key: "price_desc", label: "Price: high to low" }
];

const control = "h-10 px-3 rounded-md border border-ink-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-500";

const badgeTone = (tone: Tone, active: boolean) => {
  if (!active) return "bg-ink-100 text-ink-600";
  return tone === "danger"
    ? "bg-danger-50 text-danger-700"
    : tone === "warn"
      ? "bg-warning-50 text-warning-700"
      : tone === "success"
        ? "bg-success-50 text-success-700"
        : "bg-ink-100 text-ink-600";
};

function CountBadge({ n, tone, active }: { n: number; tone: Tone; active: boolean }) {
  return (
    <span
      className={`text-[11px] font-bold px-1.5 py-0.5 rounded-pill ${badgeTone(tone, n > 0 && active)}`}
      style={{ fontVariantNumeric: "tabular-nums" }}
    >
      {n}
    </span>
  );
}

export function InventoryControls({
  counts,
  listingCounts,
  categories
}: {
  counts: { all: number; low: number; out: number };
  listingCounts: { all: number; active: number; pending: number; rejected: number; hidden: number };
  categories: string[];
}) {
  const { get, setParams } = useUrlFilters();
  const activeListing = (get("listing") || "all") as InventoryListingFilter;
  const activeStock = (get("stock") || "all") as InventoryStockFilter;
  const activeSort = (get("sort") || "stock_asc") as InventorySort;

  const listingCountFor = (k: InventoryListingFilter) => listingCounts[k];
  const stockCountFor = (k: InventoryStockFilter) => (k === "low" ? counts.low : k === "out" ? counts.out : counts.all);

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

      {/* Listing-status tabs (primary) */}
      <div className="flex gap-1 border-b border-ink-200 overflow-x-auto" role="tablist" aria-label="Listing status">
        {LISTING_TABS.map(t => {
          const active = activeListing === t.key;
          return (
            <div
              key={t.key}
              className={`shrink-0 -mb-px inline-flex items-center gap-1.5 border-b-2 whitespace-nowrap ${
                active ? "border-orange-500" : "border-transparent"
              }`}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setParams({ listing: t.key === "all" ? null : t.key, stock: null })}
                className={`inline-flex items-center gap-2 pl-3 py-2.5 text-sm font-semibold ${
                  active ? "text-orange-700" : "text-ink-600 hover:text-ink-800"
                }`}
              >
                {t.label}
                <CountBadge n={listingCountFor(t.key)} tone={t.tone} active={active} />
              </button>
              {t.tip && (
                <span className="pr-2">
                  <InfoTip text={t.tip} label={`About ${t.label}`} />
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Stock-status tabs (secondary, segmented) */}
      <div
        className="inline-flex flex-wrap gap-1 rounded-lg bg-ink-100 p-1"
        role="tablist"
        aria-label="Stock status"
      >
        {STOCK_TABS.map(t => {
          const active = activeStock === t.key;
          return (
            <div key={t.key} className="inline-flex items-center">
              <button
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setParams({ stock: t.key === "all" ? null : t.key })}
                className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap ${
                  active ? "bg-white text-ink-900 shadow-sm" : "text-ink-600 hover:text-ink-800"
                }`}
              >
                {t.label}
                <CountBadge n={stockCountFor(t.key)} tone={t.tone} active={active} />
              </button>
              {t.tip && (
                <span className="pl-0.5 pr-1">
                  <InfoTip text={t.tip} label={`About ${t.label}`} />
                </span>
              )}
            </div>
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
