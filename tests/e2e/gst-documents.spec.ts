import { expect, test } from "@playwright/test";
import {
  documentDate,
  ewayBillRequired,
  financialYearLabel,
  indiaDate,
  inr2,
  normalizeEwayBillNo,
  pickupStateConflict,
  placeOfSupplyLabel,
  supplierStateCode,
  taxHeads,
  taxSummary
} from "@/lib/gst-invoice";

// The rules behind a seller's GST documents (migration 106). Pure functions —
// no browser, no database.

test.describe("tax heads", () => {
  test("same state: CGST and SGST, equal, adding up to the GST", () => {
    expect(taxHeads(91, "19", "19")).toEqual({ kind: "intra", cgst: 45.5, sgst: 45.5, igst: 0 });
    const odd = taxHeads(90.01, "19", "19");
    expect(odd.kind).toBe("intra");
    expect(odd.cgst + odd.sgst).toBeCloseTo(90.01, 2);
  });

  test("different states: IGST only", () => {
    expect(taxHeads(180, "19", "18")).toEqual({ kind: "inter", cgst: 0, sgst: 0, igst: 180 });
  });

  test("a state we cannot read: no head is guessed", () => {
    expect(taxHeads(180, null, "19").kind).toBe("unknown");
    expect(taxHeads(180, "19", null).kind).toBe("unknown");
  });

  test("an invoice's summary: per rate, after the coupon, heads adding up", () => {
    // ₹1,180 at 18% + ₹1,050 at 5%, with a 10% coupon, delivered in the same state.
    const s = taxSummary(
      [
        { line_total: 1180, gst_rate_pct: 18 },
        { line_total: 1050, gst_rate_pct: 5 }
      ],
      0.9,
      "19",
      "19"
    );
    expect(s.kind).toBe("intra");
    expect(s.rows.map(r => [r.rate, r.gst])).toEqual([
      [5, 45],
      [18, 162]
    ]);
    expect(s.gst).toBe(207);
    expect(s.cgst + s.sgst).toBe(207);
    expect(s.igst).toBe(0);
    // A pre-103 line with no rate reads as 18%, sent to another state.
    const other = taxSummary([{ line_total: 1180, gst_rate_pct: null }], 1, "19", "18");
    expect(other).toMatchObject({ kind: "inter", gst: 180, igst: 180, cgst: 0, taxable: 1000 });
  });

  test("the supplier's state is its GSTIN's, else where it ships from", () => {
    expect(supplierStateCode("19BOVPB6570E1ZL", "Assam")).toBe("19");
    expect(supplierStateCode(null, "West Bengal")).toBe("19");
    expect(supplierStateCode(null, "Narnia")).toBeNull();
  });
});

test.describe("place of supply", () => {
  test("named with its GST state code", () => {
    expect(placeOfSupplyLabel("West Bengal")).toBe("19-West Bengal");
    expect(placeOfSupplyLabel("Uluberia")).toBeNull();
  });
});

test.describe("dates and money", () => {
  test("the financial year runs April to March", () => {
    expect(financialYearLabel("2026-04-01")).toBe("2026-27");
    expect(financialYearLabel("2027-03-31")).toBe("2026-27");
    expect(financialYearLabel("2026-03-31")).toBe("2025-26");
    expect(financialYearLabel("2099-12-01")).toBe("2099-00");
  });

  test("India's date, not the server's", () => {
    // 20:00 UTC on 31 March is already 1 April in India.
    expect(indiaDate("2027-03-31T20:00:00Z")).toBe("2027-04-01");
  });

  test("a document date does not slip a day", () => {
    expect(documentDate("2026-11-06")).toBe("6 Nov 2026");
  });

  test("paise only when there are any", () => {
    expect(inr2(45.5)).toBe("₹45.50");
    expect(inr2(1200)).toBe("₹1,200");
  });
});

test.describe("e-way bill", () => {
  test("needed only above ₹50,000", () => {
    expect(ewayBillRequired(50_000)).toBe(false);
    expect(ewayBillRequired(50_001)).toBe(true);
  });

  test("a 12-digit number, spaces ignored", () => {
    expect(normalizeEwayBillNo("4123 4567 8901")).toBe("412345678901");
    expect(normalizeEwayBillNo("41234567890")).toBeNull();
    expect(normalizeEwayBillNo("41234567890a")).toBeNull();
    expect(normalizeEwayBillNo(412345678901)).toBeNull();
  });
});

test.describe("pickup state against the GSTIN", () => {
  test("another state than the GSTIN's is a conflict", () => {
    expect(pickupStateConflict("19BOVPB6570E1ZL", "Assam")).toEqual({ gstinState: "West Bengal", pickupState: "Assam" });
  });

  test("same state, no GSTIN, or an unreadable state is not", () => {
    expect(pickupStateConflict("19BOVPB6570E1ZL", "West Bengal")).toBeNull();
    expect(pickupStateConflict(null, "Assam")).toBeNull();
    expect(pickupStateConflict("19BOVPB6570E1ZL", "Uluberia")).toBeNull();
  });
});
