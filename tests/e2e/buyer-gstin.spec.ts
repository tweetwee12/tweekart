import { expect, test } from "@playwright/test";
import { gstinCheckDigitOk, normaliseGstin, parseBuyerGst, snapshotGstin } from "../../lib/gst/buyer-gstin";

test.describe("GSTIN check digit", () => {
  test("real GSTINs pass (two confirmed Active on the GST register, one seller's, one published example)", () => {
    for (const g of ["19RUEPS0808F1Z6", "19BOVPB6570E1ZL", "19GSZPD0829K1ZZ", "27AAPFU0939F1ZV"]) {
      expect(gstinCheckDigitOk(g), g).toBe(true);
    }
  });

  test("one character off fails", () => {
    expect(gstinCheckDigitOk("19RUEPS0808F1Z7")).toBe(false);
    expect(gstinCheckDigitOk("19RUEPS0809F1Z6")).toBe(false);
    expect(gstinCheckDigitOk("18RUEPS0808F1Z6")).toBe(false);
  });
});

test.describe("the checkout's GST invoice fields", () => {
  test("nothing given, or both blank: no GST invoice — and that is fine", () => {
    expect(parseBuyerGst(null)).toEqual({ ok: true, value: null });
    expect(parseBuyerGst({ gstin: " ", business_name: "" })).toEqual({ ok: true, value: null });
  });

  test("a valid GSTIN and name, tidied", () => {
    expect(parseBuyerGst({ gstin: " 19rueps0808f1z6 ", business_name: "  Al Amin   Dresses " })).toEqual({
      ok: true,
      value: { gstin: "19RUEPS0808F1Z6", business_name: "Al Amin Dresses" }
    });
  });

  test("half-filled is an error, never quietly a plain invoice", () => {
    expect(parseBuyerGst({ gstin: "", business_name: "Shop" })).toEqual({ ok: false, error: "gstin_required" });
    expect(parseBuyerGst({ gstin: "19RUEPS0808F1Z6", business_name: "" })).toEqual({ ok: false, error: "business_name_required" });
  });

  test("bad shape and bad check digit are told apart", () => {
    expect(parseBuyerGst({ gstin: "19RUEPS0808", business_name: "Shop" })).toEqual({ ok: false, error: "gstin_format" });
    expect(parseBuyerGst({ gstin: "19RUEPS0808F1Z7", business_name: "Shop" })).toEqual({ ok: false, error: "gstin_check_digit" });
  });

  test("spaces and dashes pasted from a PDF are dropped", () => {
    expect(normaliseGstin("19 RUEPS-0808 F1Z6")).toBe("19RUEPS0808F1Z6");
  });
});

test("reading a snapshot: only a well-formed GSTIN counts", () => {
  expect(snapshotGstin({ gstin: "19RUEPS0808F1Z6" })).toBe("19RUEPS0808F1Z6");
  expect(snapshotGstin({ gstin: "junk" })).toBeNull();
  expect(snapshotGstin({})).toBeNull();
  expect(snapshotGstin(null)).toBeNull();
});
