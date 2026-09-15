import { TrendingUp, TrendingDown, Minus, type LucideIcon } from "lucide-react";
import type { MetricDelta } from "../types";

// One dashboard number, what it was last period, and which way that is going.
//
// Server Component: the dashboard renders per range on the server, so there is
// no loading state to carry and nothing here needs to be interactive.

/**
 * `lowerIsBetter` inverts the colour, not the arrow: a fall in refunds is still
 * a fall, but it is good news. No metric on this dashboard uses it yet; it is
 * here so the first one that does cannot be tempted to draw a down arrow green.
 */
function DeltaBadge({ metric, lowerIsBetter = false }: { metric: MetricDelta; lowerIsBetter?: boolean }) {
  const { current, previous, change_pct: pct } = metric;
  // Nothing either period. "New" would be a lie and "0%" implies a measured
  // flat line, so a quiet dash says the only true thing: there is nothing here.
  if (current === 0 && previous === 0) {
    return <span className="text-[12px] font-bold text-ink-400">—</span>;
  }
  if (pct === null) {
    // Something now, nothing last period, so a percentage would divide by zero.
    // "New" is the honest label — and reads right for a seller's first week.
    return <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-pill bg-ink-100 text-ink-500">New</span>;
  }
  if (pct === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-[12px] font-bold text-ink-500">
        <Minus size={12} strokeWidth={2.5} /> 0%
      </span>
    );
  }
  const up = pct > 0;
  const good = lowerIsBetter ? !up : up;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span
      className={`inline-flex items-center gap-1 text-[12px] font-bold ${good ? "text-success-700" : "text-danger-700"}`}
    >
      <Icon size={12} strokeWidth={2.5} />
      {up ? "+" : ""}
      {pct}%
    </span>
  );
}

export function MetricCard({
  icon: Icon,
  label,
  value,
  metric,
  previousLabel,
  formatPrevious = n => n.toLocaleString("en-IN"),
  hint,
  lowerIsBetter
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  /** Omit for a derived figure (a rate) that has no previous-period twin. */
  metric?: MetricDelta;
  previousLabel: string;
  formatPrevious?: (n: number) => string;
  hint?: string;
  lowerIsBetter?: boolean;
}) {
  return (
    <div className="bg-white border border-ink-200 rounded-xl p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-ink-600 text-[12px] font-bold uppercase tracking-wider">
          <Icon size={14} strokeWidth={1.75} />
          {label}
        </div>
        {metric && <DeltaBadge metric={metric} lowerIsBetter={lowerIsBetter} />}
      </div>
      <div
        className="font-display font-extrabold text-3xl tracking-tight mt-2 text-navy-800"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {value}
      </div>
      {/* The comparison is spelled out rather than left as a bare arrow: "+12%"
          against an unnamed baseline is not a number anyone can check. */}
      {metric ? (
        <div className="text-[12px] text-ink-500 mt-1">
          {formatPrevious(metric.previous)} {previousLabel}
        </div>
      ) : (
        hint && <div className="text-[12px] text-ink-500 mt-1">{hint}</div>
      )}
    </div>
  );
}
