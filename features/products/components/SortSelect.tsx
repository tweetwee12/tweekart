"use client";
import { useRouter, useSearchParams, usePathname } from "next/navigation";

const OPTIONS: Array<{ value: string; label: string }> = [
  { value: "relevance",  label: "Sort: Relevance" },
  { value: "price-asc",  label: "Sort: Price (low → high)" },
  { value: "price-desc", label: "Sort: Price (high → low)" },
  { value: "discount",   label: "Sort: Biggest discount" },
  { value: "new",        label: "Sort: New arrivals" }
];

export function sortLabel(value: string): string {
  return OPTIONS.find(o => o.value === value)?.label.replace(/^Sort:\s*/, "") ?? value;
}

export function SortSelect({ value }: { value: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  return (
    <select
      value={value}
      onChange={(e) => {
        const params = new URLSearchParams(searchParams.toString());
        params.set("sort", e.target.value);
        params.delete("page"); // sort change resets pagination
        router.replace(`${pathname}?${params.toString()}`);
      }}
      className="h-10 border border-ink-200 rounded-md px-3 bg-white font-ui text-sm outline-none focus:border-orange-500"
    >
      {OPTIONS.map(o => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}
