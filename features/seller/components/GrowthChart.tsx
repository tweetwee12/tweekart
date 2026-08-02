"use client";
import { rupees } from "@/lib/format";
import type { SellerGrowthPoint } from "../types";

// Daily net revenue over the selected window. Pure CSS/flex bars — no
// charting dependency, matching PaymentsChart. Single series, so one flat
// hue (no legend needed); x-axis labels are shown every Nth bar to avoid
// overlap on longer ranges, with the exact day + amount on hover.
export function GrowthChart({ series }: { series: SellerGrowthPoint[] }) {
  const hasSales = series.some(p => p.revenue > 0);
  if (!hasSales) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <p className="font-semibold text-ink-700">No sales in this period</p>
        <p className="text-sm text-ink-500 mt-1">Revenue will chart here once orders come in.</p>
      </div>
    );
  }

  const max = Math.max(...series.map(p => p.revenue), 1);
  const labelEvery = Math.max(1, Math.ceil(series.length / 10));
  const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

  return (
    <div>
      <div className="flex items-end gap-0.5 h-48" role="img" aria-label="Daily net revenue">
        {series.map((p, i) => {
          const pct = Math.max(p.revenue > 0 ? Math.round((p.revenue / max) * 100) : 0, 2);
          return (
            <div key={p.date} className="flex-1 flex flex-col items-center justify-end gap-1.5 group relative min-w-0">
              <div
                className={`w-full rounded-t ${p.revenue > 0 ? "bg-navy-700" : "bg-ink-100"}`}
                style={{ height: `${pct}%` }}
              />
              <span className="text-[10px] text-ink-500 whitespace-nowrap truncate w-full text-center">
                {i % labelEvery === 0 ? fmtDay(p.date) : ""}
              </span>
              <span className="pointer-events-none absolute bottom-full mb-1 left-1/2 -translate-x-1/2 z-10 whitespace-nowrap rounded-md bg-navy-900 px-2 py-1 text-[11px] font-semibold text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                {fmtDay(p.date)} · {rupees(p.revenue)} · {p.orders} order{p.orders === 1 ? "" : "s"}
              </span>
            </div>
          );
        })}
      </div>
      <p className="text-[12px] text-ink-500 mt-3">Net revenue per day.</p>
    </div>
  );
}
