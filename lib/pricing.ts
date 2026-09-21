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
export const GST_RATE = 0.18;
export const PENDING_ORDER_TTL_MIN = 15;

// Extract the GST component from a tax-inclusive amount.
// Example at 18%: 1180 → 180.
export function computeTax(taxInclusiveAmount: number): number {
  return Math.round((taxInclusiveAmount * GST_RATE) / (1 + GST_RATE));
}
