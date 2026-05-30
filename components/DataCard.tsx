import type { ReactNode } from "react";

/**
 * Mobile presentation for dashboard list tables. Each row-record renders as a
 * stacked card under `md`, while the real <table> stays for `md` and up
 * (`hidden md:block`). Presentational only — owning components keep their state
 * and handlers and feed the right fields in. See CLAUDE.md "dashboard tables".
 */

export function DataCardList({ children }: { children: ReactNode }) {
  return <div className="md:hidden flex flex-col gap-3">{children}</div>;
}

export function DataCard({ children }: { children: ReactNode }) {
  return (
    <div className="bg-white border border-ink-200 rounded-xl p-4 flex flex-col gap-2.5">
      {children}
    </div>
  );
}

/** Optional prominent header (primary identifier + trailing slot e.g. a badge). */
export function DataCardHeader({ children, trailing }: { children: ReactNode; trailing?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">{children}</div>
      {trailing != null && <div className="shrink-0">{trailing}</div>}
    </div>
  );
}

/** A label / value pair. Value can wrap; long unbroken strings break to avoid overflow. */
export function DataCardRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500 pt-0.5 shrink-0">
        {label}
      </span>
      <div className="text-sm text-ink-800 text-right min-w-0 break-words">{children}</div>
    </div>
  );
}

/** Full-width footer slot for actions; separated by a hairline. */
export function DataCardActions({ children }: { children: ReactNode }) {
  return <div className="pt-1 mt-0.5 border-t border-ink-100 flex flex-wrap gap-2">{children}</div>;
}
