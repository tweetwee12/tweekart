"use client";
import { Plus, Trash2 } from "lucide-react";
import { MAX_SIZE_CHART_COLUMNS, SIZE_CHART_PRESETS, type SizeChart, type SizeChartUnit } from "@/lib/size-chart";

/**
 * The seller's size chart (migration 093), Meesho-style: one row per size,
 * one column per garment measurement, entered in inches or cm. The rows start
 * from the sizes the listing is sold in, so a seller who has picked S–XL only
 * types numbers.
 */
export function SizeChartEditor({
  value,
  onChange,
  sizes,
  error
}: {
  value: SizeChart | null;
  onChange: (next: SizeChart | null) => void;
  /** The listing's sizes, from the variant picker. */
  sizes: string[];
  error?: string;
}) {
  function start(presetId: string) {
    const preset = SIZE_CHART_PRESETS.find(p => p.id === presetId);
    if (!preset) return;
    const rowSizes = sizes.length > 0 ? sizes : ["S", "M", "L", "XL"];
    onChange({
      unit: value?.unit ?? "in",
      columns: [...preset.columns],
      rows: rowSizes.map(size => ({ size, values: preset.columns.map(() => null) }))
    });
  }

  if (!value) {
    return (
      <div className="space-y-2">
        <p className="text-[13px] text-ink-600">
          Buyers pick a size from this. Measure the garment itself (laid flat, bust/chest measured across and doubled) —
          not the person wearing it.
        </p>
        <div className="flex flex-wrap gap-2">
          {SIZE_CHART_PRESETS.map(p => (
            <button
              key={p.id}
              type="button"
              onClick={() => start(p.id)}
              className="h-9 px-3 rounded-md border border-ink-300 text-[13px] font-semibold text-ink-700 hover:bg-ink-100"
            >
              + {p.label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const chart = value;
  const update = (next: Partial<SizeChart>) => onChange({ ...chart, ...next });
  const setCell = (r: number, c: number, raw: string) =>
    update({
      rows: chart.rows.map((row, i) =>
        i === r ? { ...row, values: row.values.map((v, j) => (j === c ? (raw === "" ? null : Number(raw)) : v)) } : row
      )
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[12px] font-bold text-ink-600">Measured in</span>
        {(["in", "cm"] as SizeChartUnit[]).map(u => (
          <label key={u} className="inline-flex items-center gap-1.5 text-[13px] cursor-pointer">
            <input type="radio" checked={chart.unit === u} onChange={() => update({ unit: u })} />
            {u === "in" ? "Inches" : "Centimetres"}
          </label>
        ))}
        <button
          type="button"
          onClick={() => onChange(null)}
          className="ml-auto text-[13px] font-semibold text-danger-700 hover:underline"
        >
          Remove size chart
        </button>
      </div>

      <div className="overflow-x-auto border border-ink-200 rounded-md">
        <table className="text-sm min-w-full">
          <thead className="bg-ink-100">
            <tr>
              <th className="px-2 py-2 text-left text-[12px] font-bold text-ink-600 w-24">Size</th>
              {chart.columns.map((col, c) => (
                <th key={c} className="px-1 py-1.5">
                  <div className="flex items-center gap-1">
                    <input
                      value={col}
                      onChange={e => update({ columns: chart.columns.map((x, j) => (j === c ? e.target.value : x)) })}
                      aria-label={`Measurement ${c + 1} name`}
                      className="w-28 h-8 px-2 rounded border border-ink-300 text-[12px] font-bold"
                    />
                    {chart.columns.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Remove ${col || "measurement"}`}
                        onClick={() =>
                          update({
                            columns: chart.columns.filter((_, j) => j !== c),
                            rows: chart.rows.map(row => ({ ...row, values: row.values.filter((_, j) => j !== c) }))
                          })
                        }
                        className="text-ink-400 hover:text-danger-700"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </th>
              ))}
              <th className="px-1">
                {chart.columns.length < MAX_SIZE_CHART_COLUMNS && (
                  <button
                    type="button"
                    onClick={() =>
                      update({ columns: [...chart.columns, ""], rows: chart.rows.map(row => ({ ...row, values: [...row.values, null] })) })
                    }
                    className="h-8 px-2 inline-flex items-center gap-1 rounded border border-dashed border-ink-300 text-[12px] font-semibold text-ink-600 hover:bg-white"
                  >
                    <Plus size={13} /> Column
                  </button>
                )}
              </th>
            </tr>
          </thead>
          <tbody>
            {chart.rows.map((row, r) => (
              <tr key={r} className="border-t border-ink-100">
                <td className="px-1 py-1">
                  <input
                    value={row.size}
                    onChange={e => update({ rows: chart.rows.map((x, i) => (i === r ? { ...x, size: e.target.value } : x)) })}
                    aria-label={`Size ${r + 1}`}
                    className="w-20 h-8 px-2 rounded border border-ink-300 text-[13px] font-semibold"
                  />
                </td>
                {chart.columns.map((col, c) => (
                  <td key={c} className="px-1 py-1">
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.1"
                      min={0}
                      value={row.values[c] ?? ""}
                      onChange={e => setCell(r, c, e.target.value)}
                      aria-label={`${col || "Measurement"} for size ${row.size}`}
                      className="w-28 h-8 px-2 rounded border border-ink-300 text-[13px]"
                    />
                  </td>
                ))}
                <td className="px-1">
                  <button
                    type="button"
                    aria-label={`Remove size ${row.size}`}
                    onClick={() => update({ rows: chart.rows.filter((_, i) => i !== r) })}
                    className="text-ink-400 hover:text-danger-700"
                  >
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button
        type="button"
        onClick={() => update({ rows: [...chart.rows, { size: "", values: chart.columns.map(() => null) }] })}
        className="h-8 px-3 inline-flex items-center gap-1 rounded-md border border-ink-300 text-[13px] font-semibold text-ink-700 hover:bg-ink-100"
      >
        <Plus size={14} /> Add size
      </button>
      <input
        value={chart.note ?? ""}
        onChange={e => update({ note: e.target.value || undefined })}
        maxLength={300}
        placeholder={"Optional note, e.g. “Model is 5 ft 6 in and wears size M”"}
        className="w-full h-9 px-3 rounded-md border border-ink-300 text-[13px]"
      />
      {error && <p className="text-[12px] font-semibold text-danger-700">{error}</p>}
    </div>
  );
}
