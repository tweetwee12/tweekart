import { expect, test } from "@playwright/test";
import { filterRegister, numberingGaps, parseRegisterQuery, registerQueryString, type RegisterRow } from "@/lib/gst/invoice-register";

// Admin → GST → Invoice register: the pure rules. No database.

const row = (over: Partial<RegisterRow>): RegisterRow => ({
  kind: "invoice",
  id: null,
  order_id: "o1",
  order_no: "TK-1111-1111",
  seller_id: "s1",
  seller_name: "Kurti House",
  seller_gstin: "19AAAAA0000A1Z5",
  number: "TK002/2627/1",
  date: "2026-10-03",
  against: null,
  cancelled: false,
  pos_code: "19",
  buyer_gstin: null,
  gstr1_table: "7 (B2C)",
  taxable: 1000,
  cgst: 25,
  sgst: 25,
  igst: 0,
  value: 1050,
  ...over
});

test.describe("numbering gaps", () => {
  test("a consecutive series has none", () => {
    expect(numberingGaps(["TK002/2627/1", "TK002/2627/3", "TK002/2627/2"])).toEqual([]);
  });

  test("a missing number inside the month's run is reported, per series", () => {
    expect(numberingGaps(["TK002/2627/4", "TK002/2627/7", "TK002/CN2627/1", "TK002/CN2627/2", "TK005/2627/9"])).toEqual([
      { series: "TK002/2627/", from: 4, to: 7, missing: [5, 6] }
    ]);
  });

  test("a squashed number (no slashes) is not guessed at", () => {
    expect(numberingGaps(["TK0022627100", "TK0022627102"])).toEqual([]);
  });

  test("a long run of missing numbers is capped, with the count kept", () => {
    const [g] = numberingGaps(["A/1", "A/500"]);
    expect(g.missing).toHaveLength(50);
    expect(g.missing_count).toBe(498);
  });
});

test.describe("filtering", () => {
  const rows = [
    row({}),
    row({ number: "TK002/2627/2", cancelled: true, order_no: "TK-2222-2222" }),
    row({ kind: "credit_note", number: "TK002/CN2627/1", against: "TK002/2627/1", gstr1_table: "7 (B2C)" }),
    row({ number: "TK009/2627/1", seller_id: "s2", seller_name: "Gadget Barn", buyer_gstin: "29AAFCC9980MZZT", gstr1_table: "4 (B2B)" })
  ];

  test("by kind", () => {
    expect(filterRegister(rows, { kind: "invoice", q: "", seller: null })).toHaveLength(3);
    expect(filterRegister(rows, { kind: "credit_note", q: "", seller: null }).map(r => r.number)).toEqual(["TK002/CN2627/1"]);
    expect(filterRegister(rows, { kind: "cancelled", q: "", seller: null }).map(r => r.number)).toEqual(["TK002/2627/2"]);
    expect(filterRegister(rows, { kind: "b2b", q: "", seller: null }).map(r => r.number)).toEqual(["TK009/2627/1"]);
  });

  test("by seller", () => {
    expect(filterRegister(rows, { kind: "all", q: "", seller: "s2" })).toHaveLength(1);
  });

  test("search matches number, order, buyer GSTIN or seller, ignoring case and spaces", () => {
    const q = (s: string) => filterRegister(rows, { kind: "all", q: s, seller: null }).map(r => r.number);
    expect(q("tk-2222")).toEqual(["TK002/2627/2"]);
    expect(q("29aafcc")).toEqual(["TK009/2627/1"]);
    expect(q("gadget")).toEqual(["TK009/2627/1"]);
    expect(q(" cn2627 ")).toEqual(["TK002/CN2627/1"]);
  });
});

test.describe("URL state", () => {
  const now = new Date("2026-11-13T06:00:00Z");

  test("defaults to this month in India, everything", () => {
    expect(parseRegisterQuery({}, now)).toEqual({ month: "2026-11", kind: "all", seller: null, q: "" });
  });

  test("whitelists every field", () => {
    expect(parseRegisterQuery({ month: "2026-13", kind: "drop table", seller: "x", q: "a".repeat(200) }, now)).toEqual({
      month: "2026-11",
      kind: "all",
      seller: null,
      q: "a".repeat(60)
    });
    const id = "0b9d6a5e-3f1c-4a7e-9d2b-1c2d3e4f5a6b";
    expect(parseRegisterQuery({ month: "2026-10", kind: "b2b", seller: id, q: " TK " }, now)).toEqual({ month: "2026-10", kind: "b2b", seller: id, q: "TK" });
  });

  test("round-trips through the query string, leaving defaults out", () => {
    expect(registerQueryString({ month: "2026-10", kind: "all", seller: null, q: "" })).toBe("month=2026-10");
    const qs = registerQueryString({ month: "2026-10", kind: "cancelled", seller: null, q: "TK 2" });
    expect(parseRegisterQuery(Object.fromEntries(new URLSearchParams(qs)), now)).toEqual({ month: "2026-10", kind: "cancelled", seller: null, q: "TK 2" });
  });
});
