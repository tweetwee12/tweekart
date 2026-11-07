/**
 * Which supplies and which returns belong to a GSTR-8 month, as plain data.
 *
 * GSTR-8 Table 3 reports, for each (supplier GSTIN × place of supply), the
 * supplies made in the period and the supplies RETURNED in the period, and the
 * net of the two. A return belongs to the month it happens in — not to the
 * month its goods were delivered — so that:
 *   - a month already filed never changes because of a later return, and
 *   - a return made in November of goods delivered in October reduces
 *     November's return (it used to reduce nothing once October was done).
 *
 * "Happens" = the date of the seller's credit note (migration 106), which is
 * issued when the refund is made: the same month the seller reports the credit
 * note in their own GSTR-1, so the two returns line up. A return refunded
 * before credit notes existed counts on its refund date.
 *
 * No "server-only": pure, and unit-tested (tests/e2e/gstr8-returns.spec.ts).
 */

/** Rupees of taxable value inside a GST-inclusive amount, at a line's rate (null → 18%, pre-103 lines). */
export function taxableOf(inclusive: number, gstRatePct: number | null | undefined): number {
  const rate = gstRatePct == null || !Number.isFinite(Number(gstRatePct)) ? 18 : Number(gstRatePct);
  return inclusive / (1 + rate / 100);
}

export type CreditNoteLine = { amount?: number | string | null; gst_rate_pct?: number | string | null };

/**
 * Taxable value of a credit note from its frozen lines. A note with no usable
 * lines falls back to its total at the platform rate, so it is never counted
 * as nothing.
 */
export function creditNoteTaxable(lines: unknown, total: number): number {
  const list = Array.isArray(lines) ? (lines as CreditNoteLine[]) : [];
  const usable = list.filter(l => l && Number.isFinite(Number(l.amount)));
  if (usable.length === 0) return round2(taxableOf(total, null));
  return round2(usable.reduce((s, l) => s + taxableOf(Number(l.amount), l.gst_rate_pct == null ? null : Number(l.gst_rate_pct)), 0));
}

/** `registered`: the customer gave a GSTIN at checkout (lib/gst/buyer-gstin.ts). */
export type Supply = { seller_id: string; order_id: string; pos: string | null; taxable: number; registered?: boolean };
export type Return = { seller_id: string; order_id: string; pos: string | null; taxable: number; registered?: boolean };

export type PeriodCell = {
  seller_id: string;
  pos: string | null;
  /** All supplies / returns; the `registered` figures are the part of each made to GST-registered customers. */
  gross: number;
  returns: number;
  grossRegistered: number;
  returnsRegistered: number;
  orderIds: Set<string>;
};

/**
 * One cell per (seller, place of supply): supplies delivered in the month and
 * returns made in the month, whichever month the returned goods were
 * delivered in. A seller with returns and no deliveries to that place gets a
 * cell of its own — its net is negative, which the return allows (with no tax).
 */
export function accumulatePeriod(supplies: Supply[], returns: Return[]): Map<string, PeriodCell> {
  const cells = new Map<string, PeriodCell>();
  const cell = (seller_id: string, pos: string | null) => {
    const key = `${seller_id}|${pos ?? "?"}`;
    let c = cells.get(key);
    if (!c) {
      c = { seller_id, pos, gross: 0, returns: 0, grossRegistered: 0, returnsRegistered: 0, orderIds: new Set() };
      cells.set(key, c);
    }
    return c;
  };
  for (const s of supplies) {
    if (!s.seller_id) continue;
    const c = cell(s.seller_id, s.pos);
    c.gross = round2(c.gross + s.taxable);
    if (s.registered) c.grossRegistered = round2(c.grossRegistered + s.taxable);
    c.orderIds.add(s.order_id);
  }
  for (const r of returns) {
    if (!r.seller_id) continue;
    const c = cell(r.seller_id, r.pos);
    c.returns = round2(c.returns + r.taxable);
    if (r.registered) c.returnsRegistered = round2(c.returnsRegistered + r.taxable);
  }
  return cells;
}

/** First and last calendar day of a month, "YYYY-MM-DD", for date columns. */
export function monthDates(year: number, month: number): { first: string; nextFirst: string } {
  const first = new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 10);
  const nextFirst = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  return { first, nextFirst };
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
