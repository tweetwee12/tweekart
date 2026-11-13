// Centralized B2C pricing constants. Keep in sync with the place_order
// and place_b2b_order RPCs (lib/supabase/migrations/00{1,4,6}*.sql) —
// Postgres re-derives totals server-side and the two must agree.
//
// Tax policy: prices are GST-inclusive. The customer pays the displayed
// price as-is; the GST component is *extracted* from that price for
// invoicing, never added on top. See the invoice page and order-detail
// page for how this is surfaced.

// Delivery (migration 067): the customer pays each seller's parcel at the
// courier's rate, quoted per parcel by features/shipping/pricing.ts. There is
// no free-delivery threshold. A parcel whose rate cannot be quoted is charged
// FLAT_DELIVERY_FEE; order_delivery_parcels() in SQL caps a parcel's fee at
// MAX_PARCEL_DELIVERY_FEE.
export const FLAT_DELIVERY_FEE = 49;
export const MAX_PARCEL_DELIVERY_FEE = 10000;
export const COD_MAX = 30000;
/**
 * The platform rate: what a line gets when its own rate is unknown, and what
 * every line got before migration 103. Each order line now carries its own
 * rate (order_items.gst_rate_pct) — use that wherever a line is at hand.
 */
export const GST_RATE = 0.18;
export const GST_DEFAULT_PCT = 18;
export const PENDING_ORDER_TTL_MIN = 15;
/**
 * How long past its expiry an unpaid order keeps its stock before it is
 * cancelled (migration 113's cancel_expired_orders, every 5 minutes): room for
 * a payment already under way when the 15 minutes ran out. Starting a payment
 * renews the expiry (create-order), so only orders nobody is paying for go.
 * Must match the interval in the SQL.
 */
export const EXPIRY_GRACE_MIN = 15;

// Extract the GST component from a tax-inclusive amount, at `ratePct`
// (default: the platform rate). Example at 18%: 1180 → 180; at 5%: 1050 → 50.
export function computeTax(taxInclusiveAmount: number, ratePct: number = GST_DEFAULT_PCT): number {
  return Math.round((taxInclusiveAmount * ratePct) / (100 + ratePct));
}

/** A line's rate, reading a pre-103 line (no rate stored) as the platform rate. */
export function lineGstPct(rate: number | string | null | undefined): number {
  const n = rate === null || rate === undefined || rate === "" ? NaN : Number(rate);
  return Number.isFinite(n) ? n : GST_DEFAULT_PCT;
}

/**
 * GST contained in a set of GST-inclusive lines, grouped by rate, after a
 * coupon discount apportioned by value (as place_order and order_recompute_tax
 * do). Unrounded per line; each rate's total is rounded once.
 */
export function gstByRate(
  lines: Array<{ line_total: number; gst_rate_pct?: number | string | null }>,
  discountFactor = 1
): Array<{ rate: number; taxable: number; gst: number }> {
  const acc = new Map<number, { value: number; gst: number }>();
  for (const l of lines) {
    const rate = lineGstPct(l.gst_rate_pct);
    const value = l.line_total * discountFactor;
    const a = acc.get(rate) ?? { value: 0, gst: 0 };
    a.value += value;
    a.gst += (value * rate) / (100 + rate);
    acc.set(rate, a);
  }
  return [...acc.entries()]
    .sort((x, y) => x[0] - y[0])
    .map(([rate, a]) => {
      const gst = Math.round(a.gst);
      return { rate, taxable: Math.round(a.value) - gst, gst };
    });
}
