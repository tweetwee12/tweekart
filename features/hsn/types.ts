// Shapes shared by the HSN picker (a client component), the admin manager and
// the API routes. No "server-only" — the picker reads these off its fetch.

export type HsnKind = "hsn" | "sac";

/** Where a resolved GST rate came from. See gst_rate_for_hsn() in migration 076. */
export type HsnRateSource = "code" | "parent" | "chapter";

export type HsnSearchRow = {
  code: string;
  kind: HsnKind;
  description: string;
  /**
   * The nearest meaningful heading above this code. Most 8-digit rows in the
   * CBIC master are described as just "OTHER" — the meaning lives one level up,
   * so the UI must show both.
   */
  parent_description: string | null;
  keywords: string | null;
  digits: number;
  /** Live listings on this exact code. */
  usage_count: number;
  /** The rate set on THIS code, or null. */
  gst_rate_pct: number | null;
  rate_note: string | null;
  /** The rate that applies, which may be inherited. Null = genuinely unknown. */
  effective_rate_pct: number | null;
  rate_source: HsnRateSource | null;
};

export type HsnStats = {
  total: number;
  rated: number;
  in_use: number;
  listings_with_hsn: number;
  /** Codes listings use that aren't in the master at all — typos. */
  unknown_codes: Array<{ code: string; listings: number }>;
};

/** One line explaining a resolved rate, used by the picker and the manager. */
export function describeRateSource(row: Pick<HsnSearchRow, "effective_rate_pct" | "rate_source" | "rate_note" | "code">): string | null {
  if (row.effective_rate_pct == null) return null;
  const pct = `${row.effective_rate_pct}% GST`;
  const via =
    row.rate_source === "code"
      ? "set for this code"
      : row.rate_source === "parent"
        ? "inherited from the parent heading"
        : row.rate_source === "chapter"
          ? `chapter ${row.code.slice(0, 2)} default`
          : null;
  return via ? `${pct} · ${via}` : pct;
}
