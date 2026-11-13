import Link from "next/link";
import type { FilingState } from "@/lib/gst/compliance";

/**
 * Small pieces shared by the GST compliance pages. No hooks, so server pages
 * can render them directly.
 */

const TABS = [
  { href: "/admin/gst/compliance", label: "Dashboard" },
  { href: "/admin/gst/filings", label: "Filings & challans" },
  { href: "/admin/gst", label: "GSTR-8 working" },
  { href: "/admin/gst/utility", label: "GSTR-8 utility" },
  { href: "/admin/gst/tcs", label: "TCS ledger" },
  { href: "/admin/gst/invoices", label: "Invoice register" },
  { href: "/admin/gst/reconciliation", label: "Reconciliation" },
  { href: "/admin/gst/sellers", label: "Seller GST" },
  { href: "/admin/gst/products", label: "Product tax" },
  { href: "/admin/hsn", label: "HSN manager" }
];

/** The GST pages are one job; this strip lets you move between them without the rail. */
export function GstTabs({ current }: { current: string }) {
  return (
    <nav aria-label="GST pages" className="-mx-1 overflow-x-auto">
      <ul className="flex gap-1 px-1 min-w-max">
        {TABS.map(t => {
          const active = t.href === current;
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={`h-9 px-3 inline-flex items-center rounded-md text-[13px] font-bold whitespace-nowrap ${
                  active ? "bg-navy-800 text-white" : "text-ink-600 hover:bg-ink-100"
                }`}
              >
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export type ChipTone = "success" | "warning" | "danger" | "neutral" | "info";

const CHIP: Record<ChipTone, string> = {
  success: "bg-success-50 text-success-700",
  warning: "bg-warning-50 text-warning-700",
  danger: "bg-danger-50 text-danger-700",
  neutral: "bg-ink-100 text-ink-600",
  info: "bg-[var(--tk-info-50)] text-[var(--tk-info-700)]"
};

/** Uppercase chip, per the design system's rule for status labels. */
export function Chip({ tone, children }: { tone: ChipTone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center h-5 px-2 rounded-pill text-[10px] font-extrabold uppercase tracking-wider whitespace-nowrap ${CHIP[tone]}`}>
      {children}
    </span>
  );
}

export function FilingChip({ state }: { state: FilingState }) {
  switch (state.kind) {
    case "filed":
      return <Chip tone="success">Filed</Chip>;
    case "filed_late":
      return <Chip tone="warning">Filed {state.days}d late</Chip>;
    case "due":
      return <Chip tone={state.days <= 3 ? "warning" : "neutral"}>{state.days === 0 ? "Due today" : `Due in ${state.days}d`}</Chip>;
    case "overdue":
      return <Chip tone="danger">Overdue {state.days}d</Chip>;
  }
}

export function Card({
  title,
  description,
  actions,
  children,
  id
}: {
  title?: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  id?: string;
}) {
  return (
    <section id={id} className="bg-white border border-ink-200 rounded-xl p-4 md:p-5">
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
          <div className="min-w-0">
            {title && <h2 className="font-display font-extrabold text-base text-ink-900">{title}</h2>}
            {description && <p className="text-[13px] text-ink-600 mt-1 max-w-3xl">{description}</p>}
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** Shown in place of a feature whose table is not in the database yet. */
export function NotSetUp({ migration }: { migration: string }) {
  return (
    <p className="rounded-md border border-warning-500 bg-warning-50 text-warning-700 text-[13px] font-semibold p-3">
      Not set up yet: database migration {migration} has not been applied. Everything else on this page works; this
      part starts working once it is.
    </p>
  );
}

/** "10 Nov 2026" from "2026-11-10". Calendar dates, so no time zone shift. */
export function fmtDay(ymd: string | null | undefined): string {
  if (!ymd) return "—";
  const d = new Date(`${ymd.slice(0, 10)}T00:00:00Z`);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** An instant, as India reads it. */
export function fmtIst(iso: string | null | undefined, withTime = false): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
    timeZone: "Asia/Kolkata"
  });
}

export const inr = (n: number) =>
  `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
