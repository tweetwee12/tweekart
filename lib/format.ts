// ₹ with lakh/crore comma grouping per design system rule.
export function rupees(n: number): string {
  return "₹" + n.toLocaleString("en-IN");
}

export function savings(mrp: number, price: number): number {
  return Math.max(0, mrp - price);
}

export function discountPct(mrp: number, price: number): number | null {
  if (!mrp || mrp <= price) return null;
  return Math.round(((mrp - price) / mrp) * 100);
}

/**
 * The variant a line refers to, as one readable line: `Size: M · Color: Navy`.
 *
 * Which size or colour was bought is part of WHAT was bought, so it has to read
 * the same wherever the line appears — cart, checkout, order confirmation,
 * order detail, and the tax invoice. Stated once here so those surfaces cannot
 * drift into "M" on one page and "Size: M" on the next.
 *
 * Returns null when the line has no variant, so callers can skip the row
 * entirely rather than render an empty one.
 */
export function variantSummary(attributes: Record<string, string> | null | undefined): string | null {
  if (!attributes) return null;
  const parts = Object.entries(attributes)
    .filter(([name, value]) => name.trim() && String(value).trim())
    .map(([name, value]) => `${name}: ${value}`);
  return parts.length > 0 ? parts.join(" · ") : null;
}
