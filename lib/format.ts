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
