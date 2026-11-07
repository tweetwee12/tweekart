import { expect, test } from "@playwright/test";
import { statementWindow, upcomingSellerDates } from "../../lib/gst/seller-calendar";

test.describe("a regular seller's dates", () => {
  test("on 8 November: GSTR-1 (11th) and GSTR-2B (14th) for October are coming up; GSTR-3B (20th) is not yet", () => {
    const d = upcomingSellerDates("2026-11-08", "regular");
    expect(d.map(x => x.due)).toEqual(["2026-11-11", "2026-11-14"]);
    expect(d[0]).toMatchObject({ title: "GSTR-1 for October 2026", daysLeft: 3 });
  });

  test("on 15 November only GSTR-3B is ahead", () => {
    expect(upcomingSellerDates("2026-11-15", "regular").map(x => x.title)).toEqual(["GSTR-3B for October 2026"]);
  });

  test("the due day itself still shows (0 days left); the day after it is gone", () => {
    expect(upcomingSellerDates("2026-11-20", "regular").map(x => x.daysLeft)).toEqual([0]);
    expect(upcomingSellerDates("2026-11-21", "regular")).toEqual([]);
  });

  test("January's dates are for December of the year before", () => {
    expect(upcomingSellerDates("2027-01-10", "regular")[0].title).toBe("GSTR-1 for December 2026");
  });
});

test.describe("a composition seller's dates", () => {
  test("CMP-08 by 18 January for the quarter ending December", () => {
    const d = upcomingSellerDates("2027-01-12", "composition");
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ due: "2027-01-18", title: "CMP-08 for the quarter ending December 2026" });
  });

  test("no CMP-08 outside the month after a quarter", () => {
    expect(upcomingSellerDates("2026-11-12", "composition")).toEqual([]);
  });

  test("no GSTR-1/3B reminders for a composition seller", () => {
    expect(upcomingSellerDates("2026-10-12", "composition").every(x => x.id.startsWith("cmp08"))).toBe(true);
  });
});

test("last month's statement matters in the first half of the month", () => {
  expect(statementWindow("2026-11-08")).toEqual({ year: 2026, month: 10 });
  expect(statementWindow("2026-11-15")).toEqual({ year: 2026, month: 10 });
  expect(statementWindow("2026-11-16")).toBeNull();
});
