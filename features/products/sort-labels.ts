// Server-safe sort label lookup. Lives outside SortSelect.tsx (which is
// "use client") so server components rendering /products can import it
// without tripping the "client-only function" boundary check.
export const SORT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "relevance",  label: "Sort: Relevance" },
  { value: "price-asc",  label: "Sort: Price (low → high)" },
  { value: "price-desc", label: "Sort: Price (high → low)" },
  { value: "discount",   label: "Sort: Biggest discount" },
  { value: "new",        label: "Sort: New arrivals" }
];

export function sortLabel(value: string): string {
  return SORT_OPTIONS.find(o => o.value === value)?.label.replace(/^Sort:\s*/, "") ?? value;
}
