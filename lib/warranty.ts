/**
 * Product warranty (migration 058).
 *
 * Electronics and appliances are the categories a buyer will not commit to
 * without knowing how long the thing is covered for — a ₹40,000 washing
 * machine with no stated warranty reads as a grey import. Every other
 * category (a kurta, a bag of rice) has nothing to state, so the field is
 * asked for only where it means something: see WARRANTY_PARENT_SLUGS in
 * features/categories/taxonomy.ts.
 *
 * Stored as a whole number of MONTHS rather than free text. "1 yr", "12
 * months", "one year" and "1year" are the same promise, and only a number can
 * be compared, filtered or shown consistently — the labels below are derived
 * from it, never typed by the seller.
 *
 * 0 is a real answer, not a missing one: "No warranty" is what an unbranded
 * charger honestly offers, and the seller has to say so deliberately. Null
 * means "never asked" — every listing created before this migration, and
 * every listing outside the warranty categories.
 *
 * Shared by the product form, `validateProductDraft` and the seller/admin/
 * agent write paths, so the ladder and the cap are stated once.
 */

/**
 * The durations offered, shortest first. A ladder rather than a free number:
 * these are the terms Indian brands actually publish (6 months on
 * accessories, 1 year standard, 2 years on large appliances, 5 years on a
 * compressor), and a picker keeps "1 year" from being stored nine ways.
 */
export const WARRANTY_MONTH_OPTIONS: readonly number[] = [0, 1, 3, 6, 12, 18, 24, 36, 60] as const;

/**
 * Cap, mirrored by the check constraint in migration 058. Ten years covers
 * the longest real term on the platform (compressor and panel warranties) and
 * refuses a 1200-month typo at the database too.
 */
export const MAX_WARRANTY_MONTHS = 120;

/** Runtime guard — the API takes this off the wire, so it cannot trust the type. */
export function isWarrantyMonths(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_WARRANTY_MONTHS
  );
}

/**
 * The duration on its own — "1 year", "6 months", "No warranty". Used for the
 * options in the seller form, where the word "warranty" is already the label.
 */
export function warrantyDuration(months: number): string {
  if (!isWarrantyMonths(months)) return "—";
  if (months === 0) return "No warranty";
  if (months % 12 === 0) {
    const years = months / 12;
    return `${years} ${years === 1 ? "year" : "years"}`;
  }
  return `${months} ${months === 1 ? "month" : "months"}`;
}

/**
 * The full phrase a buyer reads — "1 year warranty", "6 months warranty",
 * "No warranty". Returns null when nothing was ever stated, so callers can
 * drop the row entirely rather than render an empty promise.
 */
export function formatWarranty(months: number | null | undefined): string | null {
  if (months == null || !isWarrantyMonths(months)) return null;
  return months === 0 ? "No warranty" : `${warrantyDuration(months)} warranty`;
}

/**
 * Normalise a warranty read back out of Postgres or off a form control.
 *
 * Null must survive the cast: `Number(null)` is 0, which would turn "never
 * stated" into an explicit "No warranty" — the opposite of what an unanswered
 * listing means, and it would pre-fill the form with a promise nobody made.
 */
export function toWarrantyMonths(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return isWarrantyMonths(n) ? n : null;
}
