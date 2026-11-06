import { expect, test } from "@playwright/test";

// The servers run on UTC; GST deadlines are India calendar days. Pin UTC so a
// helper that leans on the local clock fails here the way it would on Vercel.
process.env.TZ = "UTC";

import {
  addMonths,
  daysBetween,
  filingState,
  financialYearOf,
  gstr8DueDate,
  gstr8LateFee,
  isYmd,
  istToday,
  lateInterest,
  normaliseCode,
  periodFromFyMonth,
  periodsBetween,
  tdsDepositDueDate,
  upcomingDeadlines,
  CPIN_RE
} from "../../lib/gst/compliance";

test.describe("India calendar", () => {
  test("11:59 pm IST is still the 9th; a minute past midnight IST it is the 10th, while the server (UTC) still says the 9th", () => {
    // 18:29 UTC = 23:59 IST on the same date; 18:31 UTC = 00:01 IST next day.
    expect(istToday(new Date("2026-11-09T18:29:00Z"))).toBe("2026-11-09");
    expect(istToday(new Date("2026-11-09T18:31:00Z"))).toBe("2026-11-10");
  });

  test("date validation rejects impossible days", () => {
    expect(isYmd("2026-02-28")).toBe(true);
    expect(isYmd("2026-02-30")).toBe(false);
    expect(isYmd("2026-2-3")).toBe(false);
  });

  test("months roll across the year", () => {
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(addMonths({ year: 2027, month: 1 }, -1)).toEqual({ year: 2026, month: 12 });
    expect(periodsBetween({ year: 2026, month: 11 }, { year: 2027, month: 2 })).toHaveLength(4);
  });

  test("financial year and the utility's (FY, month) key", () => {
    expect(financialYearOf({ year: 2027, month: 3 })).toBe("2026-27");
    expect(financialYearOf({ year: 2027, month: 4 })).toBe("2027-28");
    expect(periodFromFyMonth("2026-27", "January")).toEqual({ year: 2027, month: 1 });
    expect(periodFromFyMonth("2026-27", "October")).toEqual({ year: 2026, month: 10 });
    expect(periodFromFyMonth("2026", "October")).toBeNull();
    expect(periodFromFyMonth("2026-27", "Octobre")).toBeNull();
  });
});

test.describe("due dates", () => {
  test("GSTR-8 and TCS for October are due 10 November; December's on 10 January", () => {
    expect(gstr8DueDate({ year: 2026, month: 10 })).toBe("2026-11-10");
    expect(gstr8DueDate({ year: 2026, month: 12 })).toBe("2027-01-10");
  });

  test("TDS is due the 7th, except March, which is due 30 April", () => {
    expect(tdsDepositDueDate({ year: 2026, month: 10 })).toBe("2026-11-07");
    expect(tdsDepositDueDate({ year: 2027, month: 3 })).toBe("2027-04-30");
  });

  test("the dashboard lists last month's and this month's deadlines, soonest first", () => {
    const list = upcomingDeadlines("2026-11-06");
    expect(list.map(d => d.due)).toEqual(["2026-11-07", "2026-11-10", "2026-12-07", "2026-12-10"]);
    expect(list[1]).toMatchObject({ daysLeft: 4, title: "GSTR-8 + TCS payment · October 2026" });
  });

  test("nothing is listed for months before launch", () => {
    // On 6 Sep 2026 the month just gone is August, before Tweekart launched.
    expect(upcomingDeadlines("2026-09-06").every(d => d.period.month === 9)).toBe(true);
  });
});

test.describe("filing status", () => {
  test("due, overdue, filed and filed late", () => {
    expect(filingState("2026-11-10", null, "2026-11-06")).toEqual({ kind: "due", days: 4 });
    expect(filingState("2026-11-10", null, "2026-11-10")).toEqual({ kind: "due", days: 0 });
    expect(filingState("2026-11-10", null, "2026-11-13")).toEqual({ kind: "overdue", days: 3 });
    expect(filingState("2026-11-10", "2026-11-09", "2026-12-01")).toEqual({ kind: "filed", days: 0 });
    expect(filingState("2026-11-10", "2026-11-15", "2026-12-01")).toEqual({ kind: "filed_late", days: 5 });
  });
});

test.describe("interest and late fee", () => {
  test("18% a year on ₹10,000 paid 30 days late is ₹148", () => {
    expect(lateInterest(10000, "2026-11-10", "2026-12-10")).toEqual({ days: 30, interest: 148 });
  });

  test("paid on or before the due date: no interest", () => {
    expect(lateInterest(10000, "2026-11-10", "2026-11-10")).toEqual({ days: 0, interest: 0 });
    expect(lateInterest(10000, "2026-11-10", "2026-11-01").interest).toBe(0);
  });

  test("late fee is ₹100 a day per Act, each capped at ₹5,000", () => {
    expect(gstr8LateFee("2026-11-10", "2026-11-13")).toEqual({ days: 3, cgst: 300, sgst: 300, total: 600 });
    expect(gstr8LateFee("2026-11-10", "2027-03-01").total).toBe(10000);
    expect(gstr8LateFee("2026-11-10", "2026-11-10").total).toBe(0);
  });

  test("days between dates do not drift across a month end", () => {
    expect(daysBetween("2026-01-31", "2026-03-01")).toBe(29);
  });
});

test.describe("codes typed off a PDF", () => {
  test("spaces and dashes are dropped, letters upper-cased", () => {
    expect(normaliseCode(" aa19 1126-0012345 ")).toBe("AA1911260012345");
    expect(CPIN_RE.test(normaliseCode("2611 1900 0123 45"))).toBe(true);
    expect(CPIN_RE.test("2611190001234")).toBe(false);
  });
});
