/**
 * The GST compliance calendar and its arithmetic: return periods, due dates,
 * filing status, interest and late fee.
 *
 * No "server-only": the filings page recomputes interest and late fee in the
 * browser as an admin types a date, and must agree with what the server shows.
 *
 * Every date here is an India calendar date, "YYYY-MM-DD". GST deadlines are
 * days on India's calendar, and the servers run on UTC — a bare `new Date()`
 * after 6:30 pm IST is already tomorrow in India and still today on the server.
 *
 * The law each rule rests on is cited beside it. None of it is a CA's sign-off;
 * the pages say so where the figures appear.
 */

export type Period = { year: number; month: number };

export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
] as const;

/**
 * The first return period anything can be owed for: Tweekart launched on
 * 15 September 2026. Earlier months had no sales through the platform.
 */
export const GST_TRACKING_FROM: Period = { year: 2026, month: 9 };

const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Today (or `at`) on India's calendar. */
export function istToday(at: Date = new Date()): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function ymd(year: number, month: number, day: number): string {
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (both "YYYY-MM-DD"); negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function isYmd(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

export function addMonths(p: Period, n: number): Period {
  const i = p.year * 12 + (p.month - 1) + n;
  return { year: Math.floor(i / 12), month: (i % 12) + 1 };
}

export function comparePeriods(a: Period, b: Period): number {
  return a.year * 12 + a.month - (b.year * 12 + b.month);
}

/** Every period from `start` to `end`, both included, oldest first. */
export function periodsBetween(start: Period, end: Period): Period[] {
  const out: Period[] = [];
  for (let p = start; comparePeriods(p, end) <= 0; p = addMonths(p, 1)) out.push(p);
  return out;
}

export function periodOf(date: string): Period {
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) };
}

export function periodLabel(p: Period): string {
  return `${MONTH_NAMES[p.month - 1]} ${p.year}`;
}

export function periodKey(p: Period): string {
  return `${p.year}-${String(p.month).padStart(2, "0")}`;
}

/** "2026-27" — April to March. */
export function financialYearOf(p: Period): string {
  const start = p.month >= 4 ? p.year : p.year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/**
 * The period a GSTR-8 utility draft is keyed by ("2026-27", "January") as a
 * calendar month. Mirrors `gstr8_period_locked()` in migration 105.
 */
export function periodFromFyMonth(fy: string, monthName: string): Period | null {
  const m = /^(\d{4})-\d{2}$/.exec(fy);
  const index = (MONTH_NAMES as readonly string[]).indexOf(monthName);
  if (!m || index < 0) return null;
  const month = index + 1;
  return { year: Number(m[1]) + (month <= 3 ? 1 : 0), month };
}

/**
 * GSTR-8 and the TCS it reports are both due by the 10th of the following
 * month: section 52(3) (pay within ten days after the month ends) and 52(4)
 * (the statement, by the same day).
 */
export function gstr8DueDate(p: Period): string {
  const next = addMonths(p, 1);
  return ymd(next.year, next.month, 10);
}

/**
 * Income-tax TDS deducted from sellers' payouts (0.1%, the old section 194-O;
 * section 393 of the Income-tax Act, 2025 since 1 April 2026) is deposited by
 * the 7th of the following month, and by 30 April for March. Not GST; on the
 * calendar because the platform withholds it in the same settlement.
 */
export function tdsDepositDueDate(p: Period): string {
  if (p.month === 3) return ymd(p.year, 4, 30);
  const next = addMonths(p, 1);
  return ymd(next.year, next.month, 7);
}

export type FilingState =
  | { kind: "filed"; days: 0 }
  | { kind: "filed_late"; days: number }
  | { kind: "due"; days: number }
  | { kind: "overdue"; days: number };

/** Where a return stands: filed on time, filed late, due in N days, or N days overdue. */
export function filingState(dueDate: string, filedOn: string | null, today: string): FilingState {
  if (filedOn) {
    const late = daysBetween(dueDate, filedOn);
    return late > 0 ? { kind: "filed_late", days: late } : { kind: "filed", days: 0 };
  }
  const left = daysBetween(today, dueDate);
  return left >= 0 ? { kind: "due", days: left } : { kind: "overdue", days: -left };
}

/**
 * Interest on tax paid after the due date: 18% a year, simple, for each day
 * from the day after the due date to the day it is paid (section 50(1)).
 * Rounded to the rupee, as the portal does when it asks for it.
 */
export function lateInterest(
  amount: number,
  dueDate: string,
  paidOn: string,
  ratePct = 18
): { days: number; interest: number } {
  const days = Math.max(0, daysBetween(dueDate, paidOn));
  if (days === 0 || amount <= 0) return { days, interest: 0 };
  return { days, interest: Math.round((amount * ratePct * days) / (100 * 365)) };
}

/**
 * Late fee for a GSTR-8 filed after the due date: ₹100 a day under the CGST
 * Act and ₹100 under the State Act, each capped at ₹5,000 (section 47(1)).
 * A nil return is not exempt.
 */
export const LATE_FEE_PER_DAY_EACH = 100;
export const LATE_FEE_CAP_EACH = 5000;

export function gstr8LateFee(dueDate: string, filedOn: string): { days: number; cgst: number; sgst: number; total: number } {
  const days = Math.max(0, daysBetween(dueDate, filedOn));
  const each = Math.min(days * LATE_FEE_PER_DAY_EACH, LATE_FEE_CAP_EACH);
  return { days, cgst: each, sgst: each, total: each * 2 };
}

export type Deadline = {
  id: string;
  title: string;
  detail: string;
  period: Period;
  due: string;
  /** Negative once it has passed. */
  daysLeft: number;
};

/**
 * What falls due next, for the dashboard: the month just gone (due this month)
 * and the month running now (due next month).
 */
export function upcomingDeadlines(today: string): Deadline[] {
  const current = periodOf(today);
  const out: Deadline[] = [];
  for (const p of [addMonths(current, -1), current]) {
    if (comparePeriods(p, GST_TRACKING_FROM) < 0) continue;
    const gstr8 = gstr8DueDate(p);
    out.push({
      id: `gstr8-${periodKey(p)}`,
      title: `GSTR-8 + TCS payment · ${periodLabel(p)}`,
      detail: "Pay the TCS collected (PMT-06) and file GSTR-8, in every state where you hold a TCS registration.",
      period: p,
      due: gstr8,
      daysLeft: daysBetween(today, gstr8)
    });
    const tds = tdsDepositDueDate(p);
    out.push({
      id: `tds-${periodKey(p)}`,
      title: `Income-tax TDS deposit · ${periodLabel(p)}`,
      detail: "Income tax withheld from seller payouts, not GST. Confirm the date with your CA under the Income-tax Act, 2025.",
      period: p,
      due: tds,
      daysLeft: daysBetween(today, tds)
    });
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

/** "AA1911260012345" — the portal's ARN. Loose: GSTN does not publish the format. */
export const ARN_RE = /^[A-Z0-9]{10,20}$/;
/** Common Portal Identification Number: 14 digits. */
export const CPIN_RE = /^[0-9]{14}$/;
/** Challan Identification Number: its format varies by payment mode. */
export const CIN_RE = /^[A-Z0-9]{10,25}$/;
export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

/** Upper case, spaces and dashes out — how codes get pasted off a PDF. */
export function normaliseCode(s: unknown): string {
  return String(s ?? "").toUpperCase().replace(/[\s-]+/g, "");
}

/** Rupees with paise, Indian grouping: ₹1,29,999.50. */
export function rupees2(n: number): string {
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
