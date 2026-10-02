"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CalendarDays, Filter, Loader2, Search, X } from "lucide-react";
import {
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  REFUND_STATUSES,
  SALES_PRESETS,
  STATUS_LABEL,
  activeFilterCount,
  salesHref,
  type SalesQuery
} from "@/features/admin/sales-query";
import type { SalesFilterOptions } from "@/features/admin/server/sales";

const SELECT = "h-10 px-3 rounded-md border border-ink-200 bg-white text-sm text-ink-900 focus:border-orange-500 outline-none min-w-0 w-full";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 min-w-0">
      <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">{label}</span>
      {children}
    </label>
  );
}

/**
 * The page's date range and filters. Everything lives in the URL, so a view
 * can be bookmarked or shared, and every change re-renders every section from
 * the server — no figure is ever recomputed in the browser.
 */
export function SalesControls({ query, options }: { query: SalesQuery; options: SalesFilterOptions }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const [from, setFrom] = useState(query.fromDate);
  const [to, setTo] = useState(query.toDate);
  const [search, setSearch] = useState(query.filters.q ?? "");
  const [open, setOpen] = useState(false);
  const f = query.filters;
  const n = activeFilterCount(f);

  // Any change to the slice of data starts again from page one.
  const go = (overrides: Record<string, string | undefined>) =>
    start(() => router.push(salesHref(query, { page: undefined, ...overrides }, pathname), { scroll: false }));

  const roots = options.categories.filter(c => !c.parent_id);
  const kids = (id: string) => options.categories.filter(c => c.parent_id === id);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Date range">
          <div className="relative">
            <CalendarDays size={15} strokeWidth={1.75} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500 pointer-events-none" />
            <select
              aria-label="Date range"
              value={query.preset}
              onChange={e =>
                e.target.value === "custom"
                  ? go({ range: "custom", from: query.fromDate, to: query.toDate })
                  : go({ range: e.target.value === "last_30" ? undefined : e.target.value, from: undefined, to: undefined })
              }
              className={`${SELECT} pl-9 w-auto min-w-[170px]`}
            >
              {SALES_PRESETS.map(p => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </Field>
        {query.preset === "custom" && (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={e => {
              e.preventDefault();
              go({ range: "custom", from, to });
            }}
          >
            <Field label="From">
              <input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} className={`${SELECT} w-auto`} required />
            </Field>
            <Field label="To">
              <input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} className={`${SELECT} w-auto`} required />
            </Field>
            <button type="submit" className="h-10 px-4 rounded-md bg-navy-800 text-white text-[13px] font-bold hover:bg-navy-700">
              Apply
            </button>
          </form>
        )}

        <form
          role="search"
          className="flex-1 min-w-[220px] max-w-md"
          onSubmit={e => {
            e.preventDefault();
            go({ q: search.trim() || undefined });
          }}
        >
          <Field label="Search">
            <div className="relative">
              <Search size={15} strokeWidth={1.75} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Order ID, customer or seller"
                className={`${SELECT} pl-9`}
                maxLength={80}
              />
            </div>
          </Field>
        </form>

        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          className={`h-10 px-3.5 inline-flex items-center gap-2 rounded-md border text-[13px] font-bold ${
            n > 0 ? "border-navy-800 bg-navy-800 text-white" : "border-ink-200 bg-white text-ink-700 hover:bg-ink-100"
          }`}
        >
          <Filter size={15} strokeWidth={1.75} />
          Filters{n > 0 ? ` (${n})` : ""}
        </button>
        {pending && <Loader2 size={18} className="animate-spin text-ink-500 mb-2.5" aria-label="Updating" />}
      </div>

      {open && (
        <div className="bg-white border border-ink-200 rounded-xl p-3 md:p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-3">
          <Field label="Order type">
            <select value={f.channel ?? ""} onChange={e => go({ channel: e.target.value || undefined })} className={SELECT}>
              <option value="">B2C and B2B</option>
              <option value="b2c">B2C</option>
              <option value="b2b">B2B</option>
            </select>
          </Field>
          <Field label="Seller">
            <select value={f.seller_id ?? ""} onChange={e => go({ seller: e.target.value || undefined })} className={SELECT}>
              <option value="">All sellers</option>
              {options.sellers.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Category">
            <select value={f.category_id ?? ""} onChange={e => go({ category: e.target.value || undefined })} className={SELECT}>
              <option value="">All categories</option>
              {roots.map(r => [
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>,
                ...kids(r.id).map(k => (
                  <option key={k.id} value={k.id}>
                    {"   "}
                    {k.name}
                  </option>
                ))
              ])}
            </select>
          </Field>
          <Field label="Brand">
            <select value={f.brand_id ?? ""} onChange={e => go({ brand: e.target.value || undefined })} className={SELECT}>
              <option value="">All brands</option>
              {options.brands.map(b => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Condition">
            <select value={f.condition ?? ""} onChange={e => go({ condition: e.target.value || undefined })} className={SELECT}>
              <option value="">Any condition</option>
              <option value="new">New</option>
              <option value="refurbished">Refurbished</option>
            </select>
          </Field>
          <Field label="Payment method">
            <select value={f.payment_method ?? ""} onChange={e => go({ pm: e.target.value || undefined })} className={SELECT}>
              <option value="">All methods</option>
              {PAYMENT_METHODS.map(m => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Payment status">
            <select value={f.payment_status ?? ""} onChange={e => go({ ps: e.target.value || undefined })} className={SELECT}>
              <option value="">Any payment status</option>
              {PAYMENT_STATUSES.map(s => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Order status">
            <select value={f.order_status ?? ""} onChange={e => go({ os: e.target.value || undefined })} className={SELECT}>
              <option value="">Every sale</option>
              {ORDER_STATUSES.map(s => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Refund status">
            <select value={f.refund_status ?? ""} onChange={e => go({ rs: e.target.value || undefined })} className={SELECT}>
              <option value="">Any</option>
              {REFUND_STATUSES.map(s => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>
          <div className="flex items-end">
            <button
              type="button"
              disabled={n === 0}
              onClick={() => {
                setSearch("");
                go({ channel: undefined, seller: undefined, category: undefined, brand: undefined, condition: undefined, pm: undefined, ps: undefined, os: undefined, rs: undefined, q: undefined });
              }}
              className="h-10 px-3.5 inline-flex items-center gap-1.5 rounded-md text-[13px] font-bold text-ink-600 hover:text-ink-900 disabled:opacity-40"
            >
              <X size={15} strokeWidth={2} />
              Clear filters
            </button>
          </div>
          <p className="sm:col-span-2 lg:col-span-4 xl:col-span-5 text-[12px] text-ink-500">
            Cancelled and rejected orders are not sales and are left out of every figure; pick them under Order status to list them.
            B2B orders count once the payment receipt is verified.
          </p>
        </div>
      )}
    </div>
  );
}
