import { expect, test } from "@playwright/test";
import { accumulatePeriod, creditNoteTaxable, monthDates, taxableOf } from "../../lib/gst/gstr8-period";

const cellOf = (m: ReturnType<typeof accumulatePeriod>, seller: string, pos: string | null) => m.get(`${seller}|${pos ?? "?"}`);

test.describe("GSTR-8: a return counts in the month it happens", () => {
  test("October delivery, November return: October keeps its full supply, November carries the return", () => {
    const october = accumulatePeriod([{ seller_id: "s1", order_id: "o1", pos: "19", taxable: 1000 }], []);
    const november = accumulatePeriod([], [{ seller_id: "s1", order_id: "o1", pos: "19", taxable: 400 }]);
    expect(cellOf(october, "s1", "19")).toMatchObject({ gross: 1000, returns: 0 });
    // A row of its own — returns, no supplies: net −400, which the return accepts with no tax.
    const nov = cellOf(november, "s1", "19")!;
    expect(nov.gross - nov.returns).toBe(-400);
    expect(nov.orderIds.size).toBe(0);
  });

  test("a return in the same month nets off that seller and place of supply", () => {
    const m = accumulatePeriod(
      [
        { seller_id: "s1", order_id: "o1", pos: "19", taxable: 1000 },
        { seller_id: "s1", order_id: "o2", pos: "19", taxable: 500 }
      ],
      [{ seller_id: "s1", order_id: "o1", pos: "19", taxable: 200 }]
    );
    expect(cellOf(m, "s1", "19")).toMatchObject({ gross: 1500, returns: 200 });
    expect(cellOf(m, "s1", "19")!.orderIds.size).toBe(2);
  });

  test("a return reduces the place of supply of its own order, not the seller's other rows", () => {
    const m = accumulatePeriod(
      [
        { seller_id: "s1", order_id: "o1", pos: "19", taxable: 1000 },
        { seller_id: "s1", order_id: "o2", pos: "18", taxable: 800 }
      ],
      [{ seller_id: "s1", order_id: "o9", pos: "18", taxable: 300 }]
    );
    expect(cellOf(m, "s1", "19")).toMatchObject({ gross: 1000, returns: 0 });
    expect(cellOf(m, "s1", "18")).toMatchObject({ gross: 800, returns: 300 });
  });

  test("another seller's return in the same order touches only that seller", () => {
    const m = accumulatePeriod(
      [
        { seller_id: "s1", order_id: "o1", pos: "19", taxable: 1000 },
        { seller_id: "s2", order_id: "o1", pos: "19", taxable: 600 }
      ],
      [{ seller_id: "s2", order_id: "o1", pos: "19", taxable: 600 }]
    );
    expect(cellOf(m, "s1", "19")).toMatchObject({ gross: 1000, returns: 0 });
    expect(cellOf(m, "s2", "19")).toMatchObject({ gross: 600, returns: 600 });
  });

  test("an unmappable state stays its own row, never guessed", () => {
    const m = accumulatePeriod([], [{ seller_id: "s1", order_id: "o1", pos: null, taxable: 100 }]);
    expect(cellOf(m, "s1", null)).toMatchObject({ pos: null, returns: 100 });
  });
});

test.describe("taxable value of a return", () => {
  test("from the credit note's frozen lines, each at its own rate", () => {
    expect(creditNoteTaxable([{ amount: 1180, gst_rate_pct: 18 }, { amount: 525, gst_rate_pct: 5 }], 1705)).toBe(1500);
  });

  test("a line with no rate (pre-103) reads as 18%; a note with no lines falls back to its total", () => {
    expect(creditNoteTaxable([{ amount: 1180, gst_rate_pct: null }], 1180)).toBe(1000);
    expect(creditNoteTaxable([], 1180)).toBe(1000);
    expect(creditNoteTaxable(null, 590)).toBe(500);
  });

  test("0% lines (no-GSTIN seller, bill of supply) are not reduced", () => {
    expect(creditNoteTaxable([{ amount: 499, gst_rate_pct: 0 }], 499)).toBe(499);
    expect(taxableOf(499, 0)).toBe(499);
  });

  test("credit note dates are compared as calendar dates for the month", () => {
    expect(monthDates(2026, 12)).toEqual({ first: "2026-12-01", nextFirst: "2027-01-01" });
    expect(monthDates(2027, 2)).toEqual({ first: "2027-02-01", nextFirst: "2027-03-01" });
  });
});

test.describe("GSTR-8: registered customers", () => {
  test("an order whose customer gave a GSTIN is counted in the registered columns, supplies and returns alike", () => {
    const m = accumulatePeriod(
      [
        { seller_id: "s1", order_id: "o1", pos: "19", taxable: 1000, registered: true },
        { seller_id: "s1", order_id: "o2", pos: "19", taxable: 500 }
      ],
      [{ seller_id: "s1", order_id: "o1", pos: "19", taxable: 200, registered: true }]
    );
    const c = m.get("s1|19")!;
    expect(c).toMatchObject({ gross: 1500, grossRegistered: 1000, returns: 200, returnsRegistered: 200 });
    // Unregistered part = total − registered.
    expect(c.gross - c.grossRegistered).toBe(500);
  });
});
