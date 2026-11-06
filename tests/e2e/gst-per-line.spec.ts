import { expect, test } from "@playwright/test";
import { computeTax, gstByRate, lineGstPct } from "../../lib/pricing";

/**
 * GST at each order line's own rate (migration 103). Pure functions: the
 * database stamps the rate (gst_rate_for_sale, dry-run tested by
 * _dbtools/apply-103.mjs); these are what invoices and labels compute with it.
 */
test.describe("GST per line", () => {
  test("computeTax defaults to the platform 18% and takes a rate", () => {
    expect(computeTax(1180)).toBe(180);
    expect(computeTax(1050, 5)).toBe(50);
    expect(computeTax(103, 3)).toBe(3);
    expect(computeTax(500, 0)).toBe(0);
  });

  test("a line with no stored rate (before 103) reads as 18%", () => {
    expect(lineGstPct(null)).toBe(18);
    expect(lineGstPct(undefined)).toBe(18);
    expect(lineGstPct("5.00")).toBe(5);
    expect(lineGstPct(0)).toBe(0);
  });

  test("an all-18% order gives exactly the old single figure", () => {
    // The old invoice: computeTax(after-discount total).
    const lines = [{ line_total: 499 }, { line_total: 299 }];
    const rows = gstByRate(lines, (798 - 50) / 798);
    expect(rows).toHaveLength(1);
    expect(rows[0].rate).toBe(18);
    expect(rows[0].gst).toBe(computeTax(748));
  });

  test("a mixed order is split by rate, the coupon apportioned by value", () => {
    const rows = gstByRate(
      [
        { line_total: 1050, gst_rate_pct: 5 }, // kurti
        { line_total: 1180, gst_rate_pct: 18 }, // charger
        { line_total: 200, gst_rate_pct: 0 } // plant
      ],
      1
    );
    expect(rows.map(r => r.rate)).toEqual([0, 5, 18]);
    expect(rows.find(r => r.rate === 5)?.gst).toBe(50);
    expect(rows.find(r => r.rate === 18)?.gst).toBe(180);
    expect(rows.find(r => r.rate === 0)?.gst).toBe(0);
    // Taxable value + GST adds back to what was paid, per rate.
    for (const r of rows) expect(r.taxable + r.gst).toBe({ 0: 200, 5: 1050, 18: 1180 }[r.rate]);
  });

  test("a discount reduces each rate's GST in proportion", () => {
    const rows = gstByRate([{ line_total: 1050, gst_rate_pct: 5 }, { line_total: 1180, gst_rate_pct: 18 }], 0.5);
    expect(rows.find(r => r.rate === 5)?.gst).toBe(25);
    expect(rows.find(r => r.rate === 18)?.gst).toBe(90);
  });
});
