import { expect, test } from "@playwright/test";
import { checkoutTaxSplit } from "@/lib/gst-invoice";

// Checkout's GST line, split into the heads the sellers' invoices will charge
// it under. Pure — no browser, no database.

const WB = "19";
const KA = "29";

test.describe("checkout tax split", () => {
  test("seller and delivery in the same state: CGST + SGST, half each", () => {
    const s = checkoutTaxSplit([{ gst: 152.54, rate_pct: 18, supplier_state: WB, charges_gst: true }], WB, 153);
    expect(s).toMatchObject({ total: 153, cgst: 76.5, sgst: 76.5, igst: 0, unsplit: 0, rate_pct: 18, no_gst: false });
  });

  test("different states: all IGST", () => {
    const s = checkoutTaxSplit([{ gst: 152.54, rate_pct: 18, supplier_state: KA, charges_gst: true }], WB, 153);
    expect(s).toMatchObject({ cgst: 0, sgst: 0, igst: 153, unsplit: 0 });
  });

  test("no delivery state yet: nothing split", () => {
    const s = checkoutTaxSplit([{ gst: 90, rate_pct: 18, supplier_state: WB, charges_gst: true }], null, 90);
    expect(s).toMatchObject({ cgst: 0, sgst: 0, igst: 0, unsplit: 90 });
  });

  test("seller's state unknown: that seller's GST stays unsplit", () => {
    const s = checkoutTaxSplit(
      [
        { gst: 50, rate_pct: 18, supplier_state: null, charges_gst: true },
        { gst: 50, rate_pct: 18, supplier_state: WB, charges_gst: true }
      ],
      WB,
      100
    );
    expect(s).toMatchObject({ cgst: 25, sgst: 25, igst: 0, unsplit: 50 });
  });

  test("two sellers, one local and one not: the heads add up to the order's whole-rupee GST", () => {
    const s = checkoutTaxSplit(
      [
        { gst: 33.33, rate_pct: 18, supplier_state: WB, charges_gst: true },
        { gst: 66.9, rate_pct: 5, supplier_state: KA, charges_gst: true }
      ],
      WB,
      100
    );
    expect(Math.round((s.cgst + s.sgst + s.igst + s.unsplit) * 100)).toBe(100 * 100);
    // 33.25 of intra-state GST: the odd paisa lands on CGST, as on the invoices (taxHeads).
    expect(s).toMatchObject({ cgst: 16.63, sgst: 16.62 });
    expect(s.igst).toBeCloseTo(66.75, 2);
    expect(s.rate_pct).toBeNull();
  });

  test("CGST and SGST differ by at most a paisa and add up exactly", () => {
    const s = checkoutTaxSplit([{ gst: 0.99, rate_pct: 18, supplier_state: WB, charges_gst: true }], WB, 1.01);
    expect(Math.round((s.cgst + s.sgst) * 100)).toBe(101);
    expect(Math.round(Math.abs(s.cgst - s.sgst) * 100)).toBeLessThanOrEqual(1);
  });

  test("a seller with no GSTIN charges no GST: no rate, no heads", () => {
    const s = checkoutTaxSplit([{ gst: 0, rate_pct: 0, supplier_state: WB, charges_gst: false }], WB, 0);
    expect(s).toMatchObject({ total: 0, cgst: 0, sgst: 0, igst: 0, unsplit: 0, rate_pct: null, no_gst: true });
  });

  test("the rate shown is the GST-charging sellers' one, not a bill of supply's 0%", () => {
    const s = checkoutTaxSplit(
      [
        { gst: 0, rate_pct: 0, supplier_state: WB, charges_gst: false },
        { gst: 45.76, rate_pct: 18, supplier_state: WB, charges_gst: true }
      ],
      WB,
      46
    );
    expect(s).toMatchObject({ rate_pct: 18, no_gst: false, cgst: 23, sgst: 23 });
  });

  test("a 0% item from a registered seller is a real 0% rate, not 'no GST'", () => {
    const s = checkoutTaxSplit([{ gst: 0, rate_pct: 0, supplier_state: WB, charges_gst: true }], WB, 0);
    expect(s).toMatchObject({ rate_pct: 0, no_gst: false });
  });

  test("no lines at all", () => {
    expect(checkoutTaxSplit([], WB, 0)).toMatchObject({ total: 0, rate_pct: null, no_gst: false, unsplit: 0 });
  });
});
