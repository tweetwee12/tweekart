"use client";
import { AlertTriangle } from "lucide-react";
import type { RevalidationIssue } from "@/features/orders/types";
import { rupees } from "@/lib/format";

function describe(i: RevalidationIssue): string {
  if (i.kind === "unavailable") {
    if (i.reason === "deleted") return "Product was removed";
    if (i.reason === "unpublished") return "Seller has unpublished this product";
    if (i.reason === "out_of_stock") return "Out of stock";
    if (i.reason === "own_state_only") {
      return `This seller delivers only within ${i.seller_state ?? "their own state"}. Choose an address there, or remove this item.`;
    }
  }
  if (i.kind === "qty_capped") return `Only ${i.available} left — quantity adjusted`;
  if (i.kind === "price_changed") return `Price updated · was ${rupees(i.old_price)}, now ${rupees(i.new_price)}`;
  return "Unavailable";
}

export function IssuesPanel({ issues, lookup }: { issues: RevalidationIssue[]; lookup: (id: string) => string }) {
  if (issues.length === 0) return null;
  return (
    <div className="bg-danger-50 border border-danger-100 rounded-md p-4 mb-4">
      <div className="flex items-center gap-2 mb-2 text-danger-700 font-bold text-sm">
        <AlertTriangle size={16} strokeWidth={1.75} />
        Some items need your attention before placing the order
      </div>
      <ul className="space-y-1 text-[13px] text-ink-700">
        {issues.map((i, idx) => (
          <li key={idx} className="flex gap-2">
            <span className="font-semibold">{lookup(i.product_id)}</span>
            <span className="text-ink-600">— {describe(i)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
