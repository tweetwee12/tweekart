import type { LucideIcon } from "lucide-react";
import { DeltaChip, StatCard, type StatTone } from "@/components/panel/StatCard";
import type { MetricDelta } from "../types";

// One dashboard number, what it was last period, and which way that is going.
//
// The card itself is the shared panel StatCard, so a seller KPI and an admin
// KPI are the same object. What lives here is the seller-specific reading of a
// MetricDelta: when a percentage is meaningful, and what the line under the
// figure should say.
//
// Server Component: the dashboard renders per range on the server, so there is
// no loading state to carry and nothing here needs to be interactive.

export function MetricCard({
  icon,
  tone,
  label,
  value,
  metric,
  previousLabel,
  formatPrevious = n => n.toLocaleString("en-IN"),
  hint,
  spark,
  lowerIsBetter
}: {
  icon: LucideIcon;
  tone?: StatTone;
  label: string;
  value: string;
  /** Omit for a derived figure (a rate) that has no previous-period twin. */
  metric?: MetricDelta;
  previousLabel: string;
  formatPrevious?: (n: number) => string;
  hint?: string;
  /** Recent history, oldest first — drawn as a sparkline beside the figure. */
  spark?: number[];
  /**
   * Inverts the colour, not the arrow: a fall in refunds is still a fall, but
   * it is good news. No metric on this dashboard uses it yet; it is here so the
   * first one that does cannot be tempted to draw a down arrow green.
   */
  lowerIsBetter?: boolean;
}) {
  // Nothing in either period. A chip would have to say "0%" — which implies a
  // measured flat line — or "New", which would be a lie. It says nothing.
  const dead = metric && metric.current === 0 && metric.previous === 0;

  return (
    <StatCard
      icon={icon}
      tone={tone}
      label={label}
      value={value}
      delta={
        metric && !dead ? <DeltaChip pct={metric.change_pct} lowerIsBetter={lowerIsBetter} /> : undefined
      }
      // The comparison is spelled out rather than left as a bare arrow: "+12%"
      // against an unnamed baseline is not a number anyone can check.
      sub={metric ? `${formatPrevious(metric.previous)} ${previousLabel}` : hint}
      spark={spark}
    />
  );
}
