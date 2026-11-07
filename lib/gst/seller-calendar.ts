/**
 * A seller's own GST dates, for the reminders on their dashboard.
 *
 * Tweekart files GSTR-8 by the 10th; the seller then sees the TCS in their
 * GSTR-2B (generated on the 14th), accepts it, and files their own returns.
 * These are the general due dates; a seller on the quarterly (QRMP) scheme or
 * with an extended date has different ones, and the reminder says so rather
 * than pretending to know which scheme they are on.
 *
 * Pure, India calendar dates ("YYYY-MM-DD"), unit-tested in
 * tests/e2e/seller-gst-calendar.spec.ts.
 */
import { addMonths, daysBetween, periodLabel, periodOf, ymd, type Period } from "./compliance";

export type SellerKind = "regular" | "composition";

export type SellerDate = {
  id: string;
  title: string;
  detail: string;
  due: string;
  daysLeft: number;
};

/** The dates that fall within the next `windowDays` (today included). */
export function upcomingSellerDates(today: string, kind: SellerKind, windowDays = 7): SellerDate[] {
  const current = periodOf(today);
  const last = addMonths(current, -1);
  const out: SellerDate[] = [];
  const add = (id: string, title: string, detail: string, due: string) => {
    const daysLeft = daysBetween(today, due);
    if (daysLeft >= 0 && daysLeft <= windowDays) out.push({ id, title, detail, due, daysLeft });
  };
  if (kind === "regular") {
    add(
      `gstr1-${key(last)}`,
      `GSTR-1 for ${periodLabel(last)}`,
      "Report your sales through Tweekart in Table 14 (supplies through an e-commerce operator) — your GST statement here has the figures. Monthly filers; on QRMP the date differs.",
      ymd(current.year, current.month, 11)
    );
    add(
      `gstr2b-${key(last)}`,
      `GSTR-2B for ${periodLabel(last)} is ready`,
      "Check the TCS Tweekart withheld under \"TDS/TCS credit received\" and accept it, so it reaches your cash ledger. If a figure is wrong, report it on your GST statement page.",
      ymd(current.year, current.month, 14)
    );
    add(
      `gstr3b-${key(last)}`,
      `GSTR-3B for ${periodLabel(last)}`,
      "Pay your tax, using the TCS credit you accepted. Monthly filers; on QRMP it is the 22nd or 24th.",
      ymd(current.year, current.month, 20)
    );
  } else if (current.month % 3 === 1) {
    // Composition: CMP-08 for the quarter just ended, by the 18th.
    const quarterEnd = last;
    add(
      `cmp08-${key(quarterEnd)}`,
      `CMP-08 for the quarter ending ${periodLabel(quarterEnd)}`,
      "Composition taxpayers pay the quarter's tax by the 18th. Remember: you can only sell within your own state.",
      ymd(current.year, current.month, 18)
    );
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

/** The first half of a month is when last month's statement matters. */
export function statementWindow(today: string): Period | null {
  return Number(today.slice(8, 10)) <= 15 ? addMonths(periodOf(today), -1) : null;
}

const key = (p: Period) => `${p.year}-${String(p.month).padStart(2, "0")}`;
