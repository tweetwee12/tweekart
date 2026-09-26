import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { pct } from "@/features/notifications/push-analytics";

// Server-rendered building blocks shared by Admin → Push analytics and its
// campaign pages. No client JS: the range/window pickers are plain links.

export function Kpi({ icon: Icon, label, value, sub }: { icon: LucideIcon; label: string; value: string; sub?: string }) {
  return (
    <div className="bg-white border border-ink-200 rounded-xl p-4 sm:p-5 min-w-0">
      <div className="flex items-center gap-2 text-ink-600 text-[11px] sm:text-[12px] font-bold uppercase tracking-wider">
        <Icon size={14} strokeWidth={1.75} className="shrink-0" />
        <span className="truncate">{label}</span>
      </div>
      <div className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight mt-2 text-navy-800 truncate" style={{ fontVariantNumeric: "tabular-nums" }}>
        {value}
      </div>
      {sub && <div className="text-[12px] text-ink-500 mt-1">{sub}</div>}
    </div>
  );
}

export function MiniStat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-white border border-ink-200 rounded-lg px-4 py-3 min-w-0">
      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 truncate">{label}</div>
      <div className="font-display font-extrabold text-lg text-navy-800 tabular-nums">{value}</div>
      {sub && <div className="text-[11px] text-ink-500">{sub}</div>}
    </div>
  );
}

export function Card({ title, sub, action, children }: { title: string; sub?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-ink-200 rounded-xl p-4 sm:p-5 min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div className="min-w-0">
          <h2 className="font-display font-extrabold text-base">{title}</h2>
          {sub && <p className="text-[12px] text-ink-500 mt-0.5">{sub}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`w-2.5 h-2.5 rounded-sm ${className}`} />
      {label}
    </span>
  );
}

/** A segmented control made of links, e.g. 7 / 30 / 90 days. */
export function Segmented({ label, options, current, href }: { label: string; options: Array<{ value: number; text: string }>; current: number; href: (v: number) => string }) {
  return (
    <nav className="inline-flex rounded-md border border-ink-200 bg-white p-0.5" aria-label={label}>
      {options.map(o => (
        <Link
          key={o.value}
          href={href(o.value)}
          className={`px-2.5 sm:px-3 py-1.5 rounded text-[13px] font-bold whitespace-nowrap ${o.value === current ? "bg-navy-800 text-white" : "text-ink-600 hover:bg-ink-100"}`}
        >
          {o.text}
        </Link>
      ))}
    </nav>
  );
}

/** Horizontal funnel: each step's bar is its share of the first step. */
export function FunnelBars({ steps }: { steps: Array<{ label: string; value: number; note?: string }> }) {
  const top = Math.max(1, steps[0]?.value ?? 0);
  return (
    <ol className="space-y-2.5">
      {steps.map((s, i) => (
        <li key={s.label}>
          <div className="flex justify-between gap-3 text-sm">
            <span className="font-semibold">{s.label}</span>
            <span className="tabular-nums text-ink-700">
              <b>{s.value.toLocaleString("en-IN")}</b>
              {i > 0 && <span className="text-ink-500"> · {pct(s.value, steps[i - 1]!.value)} of previous</span>}
            </span>
          </div>
          <div className="h-2.5 rounded-pill bg-ink-100 mt-1 overflow-hidden">
            <div className="h-full rounded-pill bg-orange-500" style={{ width: `${Math.min(100, (s.value / top) * 100)}%` }} />
          </div>
          {s.note && <div className="text-[11px] text-ink-500 mt-0.5">{s.note}</div>}
        </li>
      ))}
    </ol>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-ink-500">{children}</p>;
}
