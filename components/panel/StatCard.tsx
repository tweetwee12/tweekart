import { Minus, TrendingDown, TrendingUp, type LucideIcon } from "lucide-react";

/**
 * The panel's one number card: icon tile, label, figure, and — when the caller
 * has the history to back them — a change against the previous period and a
 * sparkline. Admin and seller share it so a KPI reads the same in both panels.
 *
 * Presentational and server-safe: every page that uses it renders on the server.
 */

export type StatTone = "neutral" | "success" | "warning" | "danger" | "info" | "b2b";

const TILE: Record<StatTone, string> = {
  neutral: "bg-ink-100 text-navy-800",
  success: "bg-success-50 text-success-700",
  warning: "bg-warning-50 text-warning-700",
  danger: "bg-danger-50 text-danger-700",
  info: "bg-[var(--tk-info-50)] text-[var(--tk-info-700)]",
  b2b: "bg-b2b-50 text-b2b-500"
};

const BAR: Record<StatTone, string> = {
  neutral: "bg-navy-800",
  success: "bg-success-600",
  warning: "bg-warning-500",
  danger: "bg-danger-500",
  info: "bg-[var(--tk-info-500)]",
  b2b: "bg-b2b-500"
};

/**
 * Percent change against the previous period.
 *
 * `null` means the previous period was zero, so there is no percentage to
 * compute — "New" is the honest label, and it reads right for a first week.
 * `lowerIsBetter` flips the colour, never the arrow: a fall in returns is still
 * a fall, it is just good news.
 */
export function DeltaChip({
  pct,
  lowerIsBetter = false
}: {
  pct: number | null;
  lowerIsBetter?: boolean;
}) {
  if (pct === null) {
    return <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-pill bg-ink-100 text-ink-500">New</span>;
  }
  if (pct === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-[12px] font-bold px-1.5 py-0.5 rounded-pill bg-ink-100 text-ink-500">
        <Minus size={11} strokeWidth={2.5} />0%
      </span>
    );
  }
  const up = pct > 0;
  const good = lowerIsBetter ? !up : up;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span
      className={`inline-flex items-center gap-1 text-[12px] font-bold px-1.5 py-0.5 rounded-pill ${
        good ? "bg-success-50 text-success-700" : "bg-danger-50 text-danger-700"
      }`}
    >
      <Icon size={11} strokeWidth={2.5} />
      {up ? "+" : ""}
      {pct}%
    </span>
  );
}

const SPARK_BARS = 12;

/**
 * Sums a series down to at most SPARK_BARS buckets, so a 90-day series and a
 * 7-day one draw the same width. The component does this rather than its
 * callers: how many bars stay legible is a property of this card, not of the
 * data any page happens to hold.
 */
function condense(values: number[]): number[] {
  if (values.length <= SPARK_BARS) return values;
  const per = Math.ceil(values.length / SPARK_BARS);
  const out: number[] = [];
  for (let i = 0; i < values.length; i += per) {
    out.push(values.slice(i, i + per).reduce((s, v) => s + v, 0));
  }
  return out;
}

/** Bar sparkline — no axis, no labels; it is shape, not a reading. */
function Sparkline({ values, tone }: { values: number[]; tone: StatTone }) {
  const bars = condense(values);
  const max = Math.max(...bars, 1);
  return (
    <div className="hidden sm:flex items-end gap-[3px] h-9 shrink-0" aria-hidden>
      {bars.map((v, i) => (
        <span
          key={i}
          className={`w-[5px] rounded-sm ${v > 0 ? BAR[tone] : "bg-ink-200"} ${v > 0 ? "opacity-80" : ""}`}
          style={{ height: `${v > 0 ? Math.max((v / max) * 100, 8) : 8}%` }}
        />
      ))}
    </div>
  );
}

export function StatCard({
  icon: Icon,
  tone = "neutral",
  label,
  value,
  delta,
  sub,
  spark,
  progress
}: {
  icon: LucideIcon;
  tone?: StatTone;
  label: string;
  value: string;
  /** Usually a <DeltaChip />. Omit for a figure with no previous-period twin. */
  delta?: React.ReactNode;
  /** One line under the figure — say what the number is measured against. */
  sub?: string;
  /** Recent history, oldest first. At most ~12 points stay legible. */
  spark?: number[];
  /** 0–100. A share of something whole, e.g. how far through a target. */
  progress?: number;
}) {
  return (
    <div className="bg-white border border-ink-200 rounded-xl p-4 md:p-5 overflow-hidden">
      <div className="flex items-start gap-3">
        <span className={`w-10 h-10 shrink-0 rounded-lg grid place-items-center ${TILE[tone]}`}>
          <Icon size={18} strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 truncate">{label}</div>
          <div className="flex items-baseline gap-2 flex-wrap mt-0.5">
            <span
              className="font-display font-extrabold text-2xl md:text-[28px] leading-tight tracking-tight text-navy-800"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {value}
            </span>
            {delta}
          </div>
          {sub && <div className="text-[12px] text-ink-500 mt-0.5 truncate">{sub}</div>}
        </div>
        {spark && spark.length > 0 && <Sparkline values={spark} tone={tone} />}
      </div>
      {progress !== undefined && (
        <div className="mt-4 h-1.5 rounded-pill bg-ink-100 overflow-hidden">
          <div
            className={`h-full rounded-pill ${BAR[tone]}`}
            style={{ width: `${Math.min(Math.max(progress, 0), 100)}%` }}
          />
        </div>
      )}
    </div>
  );
}
