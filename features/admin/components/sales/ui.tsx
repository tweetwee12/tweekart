import Link from "next/link";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, SearchX } from "lucide-react";
import { STATUS_LABEL } from "@/features/admin/sales-query";

// Server-safe building blocks for Admin → Sales, in the panel's own idiom:
// white cards on the canvas, ink-100 table heads, pill badges.

export function Panel({
  title,
  subtitle,
  actions,
  children,
  flush = false
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  flush?: boolean;
}) {
  return (
    <section className="bg-white border border-ink-200 rounded-xl overflow-hidden min-w-0">
      <header className="px-4 md:px-5 py-3.5 border-b border-ink-100 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display font-extrabold text-base">{title}</h2>
          {subtitle && <p className="text-[12px] text-ink-500 mt-0.5">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
      </header>
      <div className={flush ? "" : "p-4 md:p-5"}>{children}</div>
    </section>
  );
}

const TONE: Record<string, string> = {
  delivered: "bg-success-50 text-success-700",
  paid: "bg-success-50 text-success-700",
  payable: "bg-success-50 text-success-700",
  shipped: "bg-[var(--tk-info-50)] text-[var(--tk-info-700)]",
  packed: "bg-[var(--tk-info-50)] text-[var(--tk-info-700)]",
  confirmed: "bg-[var(--tk-info-50)] text-[var(--tk-info-700)]",
  partially_settled: "bg-[var(--tk-info-50)] text-[var(--tk-info-700)]",
  placed: "bg-ink-100 text-ink-700",
  pending: "bg-warning-50 text-warning-700",
  unsettled: "bg-warning-50 text-warning-700",
  partially_refunded: "bg-warning-50 text-warning-700",
  adjusted: "bg-warning-50 text-warning-700",
  refunded: "bg-danger-50 text-danger-700",
  failed: "bg-danger-50 text-danger-700",
  cancelled: "bg-danger-50 text-danger-700",
  rejected: "bg-danger-50 text-danger-700"
};

export function StatusBadge({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="text-ink-400">—</span>;
  return (
    <span className={`inline-block whitespace-nowrap text-[11px] font-bold px-2 py-0.5 rounded-pill ${TONE[value] ?? "bg-ink-100 text-ink-700"}`}>
      {STATUS_LABEL[value] ?? value}
    </span>
  );
}

export function ChannelBadge({ channel }: { channel: "b2c" | "b2b" }) {
  return (
    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${channel === "b2b" ? "bg-b2b-50 text-b2b-500" : "bg-ink-100 text-ink-700"}`}>
      {channel.toUpperCase()}
    </span>
  );
}

export function MethodLabel({ method }: { method: string }) {
  return <span className="text-[12px] font-semibold text-ink-700 whitespace-nowrap">{STATUS_LABEL[method] ?? method}</span>;
}

export function EmptyState({ title = "No sales found for this period", hint }: { title?: string; hint?: string }) {
  return (
    <div className="py-12 px-4 text-center">
      <span className="mx-auto w-12 h-12 rounded-xl bg-ink-100 text-ink-500 grid place-items-center">
        <SearchX size={22} strokeWidth={1.75} />
      </span>
      <div className="font-display font-extrabold text-base mt-3">{title}</div>
      <p className="text-sm text-ink-500 mt-1 max-w-md mx-auto">
        {hint ?? "Try a wider date range, or clear a filter."}
      </p>
    </div>
  );
}

export function SkeletonBlock({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-ink-100 ${className}`} />;
}

export function KpiSkeleton({ cards = 8 }: { cards?: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4" aria-busy aria-label="Loading figures">
      {Array.from({ length: cards }, (_, i) => (
        <div key={i} className="bg-white border border-ink-200 rounded-xl p-5 flex gap-3">
          <SkeletonBlock className="w-10 h-10 rounded-lg" />
          <div className="flex-1 space-y-2">
            <SkeletonBlock className="h-3 w-24" />
            <SkeletonBlock className="h-7 w-32" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function PanelSkeleton({ title, rows = 6 }: { title: string; rows?: number }) {
  return (
    <Panel title={title}>
      <div className="space-y-3" aria-busy aria-label={`Loading ${title.toLowerCase()}`}>
        {Array.from({ length: rows }, (_, i) => (
          <SkeletonBlock key={i} className="h-8 w-full" />
        ))}
      </div>
    </Panel>
  );
}

/** A header cell that sorts by its key; the arrow marks the active one. */
export function SortTh({
  label,
  sortKey,
  active,
  dir,
  hrefFor,
  align = "right"
}: {
  label: string;
  sortKey: string;
  active: string;
  dir: "asc" | "desc";
  hrefFor: (sort: string, dir: "asc" | "desc") => string;
  align?: "left" | "right";
}) {
  const on = active === sortKey;
  const next = on && dir === "desc" ? "asc" : "desc";
  return (
    <th
      className={`px-3 py-2.5 whitespace-nowrap ${align === "right" ? "text-right" : "text-left"}`}
      aria-sort={on ? (dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <Link href={hrefFor(sortKey, next)} scroll={false} className={`inline-flex items-center gap-1 hover:text-ink-900 ${on ? "text-ink-900" : ""}`}>
        {label}
        {on && (dir === "asc" ? <ArrowUp size={12} strokeWidth={2.5} /> : <ArrowDown size={12} strokeWidth={2.5} />)}
      </Link>
    </th>
  );
}

export function Th({ children, align = "right" }: { children: React.ReactNode; align?: "left" | "right" }) {
  return <th className={`px-3 py-2.5 whitespace-nowrap ${align === "right" ? "text-right" : "text-left"}`}>{children}</th>;
}

export const THEAD = "bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600";
export const TD = "px-3 py-2.5 align-top";
export const TDN = "px-3 py-2.5 align-top text-right tabular-nums whitespace-nowrap";

export function Pagination({
  page,
  total,
  pageSize,
  hrefFor
}: {
  page: number;
  total: number;
  pageSize: number;
  hrefFor: (page: number) => string;
}) {
  if (total === 0) return null;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const btn = "h-9 px-3 inline-flex items-center gap-1 rounded-md border border-ink-200 bg-white text-[13px] font-bold";
  return (
    <nav className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-ink-100" aria-label="Pagination">
      <span className="text-[12px] text-ink-500 tabular-nums">
        {from.toLocaleString("en-IN")}–{to.toLocaleString("en-IN")} of {total.toLocaleString("en-IN")}
      </span>
      <div className="flex items-center gap-2">
        {page > 1 ? (
          <Link href={hrefFor(page - 1)} scroll={false} className={`${btn} text-ink-700 hover:bg-ink-100`}>
            <ChevronLeft size={15} strokeWidth={2} /> Previous
          </Link>
        ) : (
          <span className={`${btn} text-ink-300`} aria-disabled>
            <ChevronLeft size={15} strokeWidth={2} /> Previous
          </span>
        )}
        <span className="text-[12px] font-bold text-ink-600 tabular-nums">
          {page} / {pages}
        </span>
        {page < pages ? (
          <Link href={hrefFor(page + 1)} scroll={false} className={`${btn} text-ink-700 hover:bg-ink-100`}>
            Next <ChevronRight size={15} strokeWidth={2} />
          </Link>
        ) : (
          <span className={`${btn} text-ink-300`} aria-disabled>
            Next <ChevronRight size={15} strokeWidth={2} />
          </span>
        )}
      </div>
    </nav>
  );
}

/** One label / figure row of a financial breakdown. */
export function Figure({
  label,
  value,
  strong,
  muted,
  sub
}: {
  label: string;
  value: React.ReactNode;
  strong?: boolean;
  muted?: boolean;
  sub?: string;
}) {
  return (
    <div className={`flex items-start justify-between gap-3 py-1.5 ${strong ? "border-t border-ink-200 mt-1 pt-2.5" : ""}`}>
      <div className="min-w-0">
        <div className={`text-[13px] ${strong ? "font-bold text-ink-900" : muted ? "text-ink-500" : "text-ink-700"}`}>{label}</div>
        {sub && <div className="text-[11px] text-ink-500">{sub}</div>}
      </div>
      <div
        className={`text-[13px] tabular-nums whitespace-nowrap ${
          strong ? "font-extrabold text-navy-800" : muted ? "text-ink-500" : "font-semibold text-ink-900"
        }`}
      >
        {value}
      </div>
    </div>
  );
}
