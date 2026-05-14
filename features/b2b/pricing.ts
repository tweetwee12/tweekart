import type { PriceTier } from "./types";

// Pick the tier whose [min_qty, max_qty] band contains qty. max_qty = null means open-ended.
// Returns null when no tier matches (e.g. qty below the smallest tier's min_qty).
export function findActiveTier(tiers: PriceTier[], qty: number): PriceTier | null {
  if (qty <= 0) return null;
  for (const t of tiers) {
    const lo = t.min_qty;
    const hi = t.max_qty ?? Number.MAX_SAFE_INTEGER;
    if (qty >= lo && qty <= hi) return t;
  }
  return null;
}

// Sorted ascending by min_qty so the UI can render a clean ladder.
export function sortTiers(tiers: PriceTier[]): PriceTier[] {
  return [...tiers].sort((a, b) => a.min_qty - b.min_qty);
}

export function formatTierRange(t: PriceTier): string {
  if (t.max_qty == null) return `${t.min_qty}+ units`;
  return `${t.min_qty}–${t.max_qty} units`;
}
