// Size charts (migration 093), the way Meesho does them: the seller enters the
// garment's own measurements for each size, in inches or centimetres, and the
// product page shows the table with an inches/cm switch.
//
// Shared by the seller form (client), the save path (server) and the product
// page, so the three agree on the shape and the rules. No "server-only".

export type SizeChartUnit = "in" | "cm";

export type SizeChart = {
  unit: SizeChartUnit;
  columns: string[];
  rows: Array<{ size: string; values: Array<number | null> }>;
  note?: string;
};

export const CM_PER_INCH = 2.54;
export const MAX_SIZE_CHART_COLUMNS = 8;
export const MAX_SIZE_CHART_ROWS = 20;

/**
 * Starting columns by kind of garment. A seller picks one and can then rename,
 * add or remove columns — these only save typing.
 */
export const SIZE_CHART_PRESETS: Array<{ id: string; label: string; columns: string[] }> = [
  { id: "top", label: "Tops, kurtis, shirts, dresses", columns: ["Bust / Chest", "Waist", "Shoulder", "Length"] },
  { id: "bottom", label: "Trousers, jeans, leggings, skirts", columns: ["Waist", "Hip", "Length", "Inseam"] },
  { id: "saree", label: "Sarees, dupattas", columns: ["Length", "Width", "Blouse piece length"] },
  { id: "footwear", label: "Footwear", columns: ["Foot length", "UK size", "EU size"] },
  { id: "kids", label: "Kids' clothing", columns: ["Age (years)", "Chest", "Waist", "Length"] }
];

/** Category slugs whose listings are offered the size chart section. */
export const SIZE_CHART_CATEGORY_SLUGS = new Set([
  "fashion-lifestyle",
  "mens-apparel",
  "womens-apparel",
  "footwear",
  "fashion-accessories",
  "kids-fashion"
]);

/** Columns that hold counts or sizes rather than lengths, so are never converted. */
export function isUnitless(column: string): boolean {
  return /\b(age|uk|eu|us|size|years?)\b/i.test(column);
}

/** A value in the chart's unit, shown in `to`. */
export function convert(value: number, from: SizeChartUnit, to: SizeChartUnit, column: string): number {
  if (from === to || isUnitless(column)) return value;
  const out = to === "cm" ? value * CM_PER_INCH : value / CM_PER_INCH;
  return Math.round(out * 10) / 10;
}

/**
 * Clean and check a size chart from a form or API body. Null (or an empty
 * table) means "no chart". Returns an error string for anything a buyer would
 * be misled by: a size with no measurements, a nonsense number, duplicates.
 */
export function parseSizeChart(input: unknown): { ok: true; value: SizeChart | null } | { ok: false; error: string } {
  if (input == null) return { ok: true, value: null };
  if (typeof input !== "object") return { ok: false, error: "Size chart is not valid" };
  const raw = input as { unit?: unknown; columns?: unknown; rows?: unknown; note?: unknown };
  const unit: SizeChartUnit = raw.unit === "cm" ? "cm" : "in";
  const columns = (Array.isArray(raw.columns) ? raw.columns : []).map(c => String(c ?? "").trim());
  const rows = (Array.isArray(raw.rows) ? raw.rows : [])
    .map(r => r as { size?: unknown; values?: unknown })
    .map(r => ({
      size: String(r.size ?? "").trim(),
      values: (Array.isArray(r.values) ? r.values : []).map(v =>
        v === "" || v == null || Number.isNaN(Number(v)) ? null : Math.round(Number(v) * 10) / 10
      )
    }))
    .filter(r => r.size || r.values.some(v => v != null));

  if (rows.length === 0) return { ok: true, value: null };
  if (columns.length === 0 || columns.some(c => !c)) return { ok: false, error: "Give every size chart column a name" };
  if (columns.length > MAX_SIZE_CHART_COLUMNS) return { ok: false, error: `Up to ${MAX_SIZE_CHART_COLUMNS} measurements` };
  if (rows.length > MAX_SIZE_CHART_ROWS) return { ok: false, error: `Up to ${MAX_SIZE_CHART_ROWS} sizes` };
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r.size) return { ok: false, error: "Every size chart row needs a size (S, M, 32, 7…)" };
    const key = r.size.toLowerCase();
    if (seen.has(key)) return { ok: false, error: `Size ${r.size} is listed twice` };
    seen.add(key);
    r.values = columns.map((_, i) => r.values[i] ?? null);
    if (r.values.every(v => v == null)) return { ok: false, error: `Add at least one measurement for size ${r.size}` };
    if (r.values.some(v => v != null && (v <= 0 || v > 500))) return { ok: false, error: `Check the measurements for size ${r.size}` };
  }
  const note = typeof raw.note === "string" && raw.note.trim() ? raw.note.trim().slice(0, 300) : undefined;
  return { ok: true, value: { unit, columns, rows, ...(note ? { note } : {}) } };
}
