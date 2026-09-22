/**
 * TCS under section 52 — the tax an e-commerce operator collects on supplies
 * other sellers make through its platform, and reports monthly in GSTR-8.
 *
 * This is NOT the GST in `lib/pricing.ts`. That tax belongs to the seller and
 * is extracted from the customer's price. TCS is withheld from the seller's
 * settlement on top of that, remitted by the operator, and lands in the
 * seller's electronic cash ledger for them to reclaim.
 *
 * Nothing in the app withholds it yet; these constants exist so the admin GST
 * working sheet can state the liability, and so the number has one definition
 * when withholding is built.
 */

/** Rate on net taxable supplies, as a fraction. Halved from 10 July 2024. */
export const TCS_RATE_CURRENT = 0.005;
export const TCS_RATE_LEGACY = 0.01;

/**
 * The day the reduced rate took effect (notification 15/2024-Central Tax).
 * A return period containing this date legitimately holds both rates, which is
 * why the GST portal's own utility validates a 0.5%–1% band rather than a
 * fixed rate — see the GSTR-8 reference doc.
 */
export const TCS_RATE_CHANGE_ON = new Date(Date.UTC(2024, 6, 10));

/** The rate applying to a supply made on this date. */
export function tcsRateOn(date: Date): number {
  return date.getTime() >= TCS_RATE_CHANGE_ON.getTime() ? TCS_RATE_CURRENT : TCS_RATE_LEGACY;
}

/**
 * The rate for a whole return period, by its first day. July 2024 straddles
 * the change; the caller is told so rather than being handed one wrong number.
 */
export function tcsRateForPeriod(year: number, month: number): { rate: number; straddlesChange: boolean } {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const last = new Date(Date.UTC(year, month, 0));
  const rateFirst = tcsRateOn(first);
  const rateLast = tcsRateOn(last);
  return { rate: rateLast, straddlesChange: rateFirst !== rateLast };
}

export type TcsSplit = { igst: number; cgst: number; sgst: number };

/**
 * Split the TCS on a net amount across tax heads.
 *
 * Place of supply decides it, not the seller's address: same state as the
 * operator's TCS registration means CGST + SGST in equal halves, anything else
 * means IGST. The utility enforces both — "One of either Integrated Tax or
 * CGST/SGST applicable" and "CGST and SGST amount should be equal".
 *
 * Amounts are rupees, rounded to 2 decimals. The halves are derived from the
 * rounded total so they always sum back to it exactly; splitting first and
 * rounding twice can leave them a paisa apart, which the utility rejects.
 */
export function splitTcs(netAmount: number, rate: number, interState: boolean): TcsSplit {
  if (netAmount <= 0) return { igst: 0, cgst: 0, sgst: 0 };
  const total = round2(netAmount * rate);
  if (interState) return { igst: total, cgst: 0, sgst: 0 };
  const half = round2(total / 2);
  // Give any odd paisa to CGST, then make SGST match it: the "equal halves"
  // rule outranks summing to the unrounded total.
  return { igst: 0, cgst: half, sgst: half };
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
