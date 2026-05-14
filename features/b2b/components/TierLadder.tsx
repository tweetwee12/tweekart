"use client";
import { rupees } from "@/lib/format";
import { formatTierRange } from "../pricing";
import type { PriceTier } from "../types";

export function TierLadder({ tiers, activeId }: { tiers: PriceTier[]; activeId: string | null }) {
  if (tiers.length === 0) {
    return (
      <p className="text-[12px] text-danger-700 font-semibold">No B2B price tiers configured for this product.</p>
    );
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {tiers.map(t => {
        const active = t.id === activeId;
        return (
          <span
            key={t.id}
            className={`text-[11px] font-bold px-2 py-1 rounded ${
              active
                ? "bg-b2b-500 text-white"
                : "bg-b2b-50 text-b2b-500"
            }`}
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {formatTierRange(t)} · {rupees(t.unit_price)}/u
          </span>
        );
      })}
    </div>
  );
}
