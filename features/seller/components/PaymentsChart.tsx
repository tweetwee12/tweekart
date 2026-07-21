"use client";
import { rupees } from "@/lib/format";
import type { Payout } from "../types";

// Net payout per period over time. Paid periods render green ("Paid"), everything
// still owed renders grey ("Outstanding"). Pure CSS/flex bars — no charting
// dependency, so it stays CSP-safe inside the app shell. Shows the most recent
// 12 periods oldest→newest.
export function PaymentsChart({ payouts }: { payouts: Payout[] }) {
  const series = [...payouts]
    .sort((a, b) => new Date(a.period_end).getTime() - new Date(b.period_end).getTime())
    .slice(-12);

  if (series.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <p className="font-semibold text-ink-700">No trend to show</p>
        <p className="text-sm text-ink-500 mt-1">There isn&apos;t enough payout history yet to chart.</p>
      </div>
    );
  }

  const max = Math.max(...series.map(p => p.net), 1);
  const fmtMonth = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

  return (
    <div>
      <div className="flex items-center gap-4 text-[12px] text-ink-600 mb-4">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm bg-success-500" /> Paid
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm bg-ink-300" /> Outstanding
        </span>
      </div>

      <div className="flex items-end gap-2 h-48" role="img" aria-label="Net payout per period">
        {series.map(p => {
          const pct = Math.max(4, Math.round((p.net / max) * 100));
          const paid = p.status === "paid";
          return (
            <div key={p.id} className="flex-1 flex flex-col items-center justify-end gap-1.5 group relative min-w-0">
              <div
                className={`w-full max-w-[36px] rounded-t ${paid ? "bg-success-500" : "bg-ink-300"}`}
                style={{ height: `${pct}%` }}
              />
              <span className="text-[10px] text-ink-500 whitespace-nowrap truncate w-full text-center">
                {fmtMonth(p.period_end)}
              </span>
              {/* hover value */}
              <span className="pointer-events-none absolute bottom-full mb-1 left-1/2 -translate-x-1/2 z-10 whitespace-nowrap rounded-md bg-navy-900 px-2 py-1 text-[11px] font-semibold text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                {rupees(p.net)}
              </span>
            </div>
          );
        })}
      </div>
      <p className="text-[12px] text-ink-500 mt-3">Net payout for each settlement period.</p>
    </div>
  );
}
