// ₹ with lakh/crore comma grouping per design system rule.
export function rupees(n: number): string {
  return "₹" + n.toLocaleString("en-IN");
}

/**
 * Dates and times as India reads them. Pages render on Vercel, whose clock is
 * UTC, so a bare toLocaleString() there prints UTC: an order placed at 4:42 am
 * on 19 Sep read "18/9/2026, 11:12 pm", and the tax invoice for a 2 am order
 * carried the previous day — on the 1st, the previous GST month. Format every
 * customer-facing date through these.
 */
export const IST = "Asia/Kolkata";

/** "19/9/2026, 4:42:39 am" */
export function istDateTime(at: string | Date): string {
  return new Date(at).toLocaleString("en-IN", { timeZone: IST });
}

/** A calendar date in India; "19 Sept 2026" unless `opts` says otherwise. */
export function istDate(
  at: string | Date,
  opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }
): string {
  return new Date(at).toLocaleDateString("en-IN", { ...opts, timeZone: IST });
}

/**
 * A courier's expected-delivery date, "5 Oct". Ekart's are absolute ISO times;
 * older bookings stored "2026-10-04 23:00:00" with no zone, which is the
 * courier's India time — read as UTC it would roll a late evening into the
 * next day. Anything unparseable is shown as given.
 */
export function courierEtaDate(etd: string): string {
  const s = etd.trim();
  const zoneless = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s);
  const d = new Date(zoneless ? `${s.replace(" ", "T")}+05:30` : s);
  return Number.isNaN(d.getTime()) ? etd : istDate(d, { day: "numeric", month: "short" });
}

/**
 * How an order was paid, in the customer's words. payment_status alone
 * misleads: a cash-on-delivery order stays "pending" for its whole life, so a
 * cancelled one read "Cash on delivery · pending" as if money were still owed.
 */
export function paymentSummary(method: string, paymentStatus: string, orderStatus: string): string {
  const closed = orderStatus === "cancelled" || orderStatus === "rejected";
  if (method === "cod") {
    if (paymentStatus === "refunded") return "Cash on delivery · refunded";
    if (paymentStatus === "paid" || orderStatus === "delivered") return "Cash on delivery · paid";
    if (closed) return "Cash on delivery · nothing charged";
    return "Cash on delivery · pay when it arrives";
  }
  if (paymentStatus === "refunded") return "Paid online · refunded";
  if (paymentStatus === "paid") return "Paid online";
  if (paymentStatus === "failed") return "Online payment failed";
  if (closed) return "Online · nothing charged";
  return "Online · awaiting payment";
}

export function savings(mrp: number, price: number): number {
  return Math.max(0, mrp - price);
}

export function discountPct(mrp: number, price: number): number | null {
  if (!mrp || mrp <= price) return null;
  return Math.round(((mrp - price) / mrp) * 100);
}

/**
 * The variant a line refers to, as one readable line: `Size: M · Color: Navy`.
 *
 * Which size or colour was bought is part of WHAT was bought, so it has to read
 * the same wherever the line appears — cart, checkout, order confirmation,
 * order detail, and the tax invoice. Stated once here so those surfaces cannot
 * drift into "M" on one page and "Size: M" on the next.
 *
 * Returns null when the line has no variant, so callers can skip the row
 * entirely rather than render an empty one.
 */
export function variantSummary(attributes: Record<string, string> | null | undefined): string | null {
  if (!attributes) return null;
  const parts = Object.entries(attributes)
    .filter(([name, value]) => name.trim() && String(value).trim())
    .map(([name, value]) => `${name}: ${value}`);
  return parts.length > 0 ? parts.join(" · ") : null;
}
