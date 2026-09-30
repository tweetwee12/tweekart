"use client";
import { useEffect, useState } from "react";
import { Ruler, X } from "lucide-react";
import { convert, isUnitless, type SizeChart, type SizeChartUnit } from "@/lib/size-chart";

/**
 * "Size chart" link beside the size picker, opening the seller's chart
 * (migration 093) with an inches/cm switch — the way Meesho shows it.
 * Measurements are the garment's own, so the note under the table says so.
 */
export function SizeChartButton({ chart, selectedSize }: { chart: SizeChart; selectedSize?: string | null }) {
  const [open, setOpen] = useState(false);
  const [unit, setUnit] = useState<SizeChartUnit>(chart.unit);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const fmt = (v: number | null, column: string) => (v == null ? "—" : String(convert(v, chart.unit, unit, column)));

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 text-[13px] font-bold text-orange-600 hover:text-orange-700"
      >
        <Ruler size={15} strokeWidth={1.75} /> Size chart
      </button>
      {open && (
        <div
          className="fixed inset-0 z-[120] bg-[rgba(14,33,49,0.55)] flex items-end md:items-center justify-center"
          role="dialog"
          aria-modal
          aria-label="Size chart"
          onClick={() => setOpen(false)}
        >
          <div
            className="bg-white w-full md:max-w-xl rounded-t-2xl md:rounded-xl p-5 max-h-[85vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display font-extrabold text-lg">Size chart</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="text-ink-500 hover:text-ink-900">
                <X size={20} />
              </button>
            </div>
            <div className="mt-3 inline-flex rounded-md border border-ink-300 overflow-hidden text-[13px] font-bold" role="group" aria-label="Units">
              {(["in", "cm"] as SizeChartUnit[]).map(u => (
                <button
                  key={u}
                  type="button"
                  aria-pressed={unit === u}
                  onClick={() => setUnit(u)}
                  className={`px-3 h-8 ${unit === u ? "bg-navy-800 text-white" : "bg-white text-ink-700 hover:bg-ink-100"}`}
                >
                  {u === "in" ? "Inches" : "Cm"}
                </button>
              ))}
            </div>
            <div className="mt-3 overflow-x-auto border border-ink-200 rounded-md">
              <table className="min-w-full text-sm" style={{ fontVariantNumeric: "tabular-nums" }}>
                <thead className="bg-ink-100 text-[12px] text-ink-600">
                  <tr>
                    <th className="px-3 py-2 text-left">Size</th>
                    {chart.columns.map(c => (
                      <th key={c} className="px-3 py-2 text-left whitespace-nowrap">
                        {c}
                        {!isUnitless(c) && <span className="font-normal"> ({unit})</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {chart.rows.map(r => {
                    const active = selectedSize != null && r.size.toLowerCase() === selectedSize.toLowerCase();
                    return (
                      <tr key={r.size} className={`border-t border-ink-100 ${active ? "bg-orange-50" : ""}`}>
                        <td className="px-3 py-2 font-bold">{r.size}</td>
                        {chart.columns.map((c, i) => (
                          <td key={c} className="px-3 py-2">{fmt(r.values[i] ?? null, c)}</td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-[12px] text-ink-500 leading-relaxed">
              Measurements are of the garment itself, provided by the seller, and may vary slightly by hand. Compare
              with a similar item you own for the best fit.
            </p>
            {chart.note && <p className="mt-1 text-[12px] text-ink-600">{chart.note}</p>}
          </div>
        </div>
      )}
    </>
  );
}
