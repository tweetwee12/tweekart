import { expect, test } from "@playwright/test";
import { STATEMENT_LINE_HEADER, buildGstStatement, monthRange, statementCsv, statementWorkbook, type StatementInput } from "@/lib/gst-statement";

// The seller's monthly GST statement (migration 106): what they need for
// GSTR-1 (sales through Tweekart, by place of supply and rate, HSN summary,
// documents issued) and to check the TCS Tweekart reports. Pure — no database.

const base: StatementInput = {
  supplierState: "19",
  chargesGst: true,
  invoices: [
    {
      invoice_no: "TK002/2627/1",
      invoice_date: "2026-10-03",
      order_no: "TK-1111-1111",
      cancelled: false,
      pos_code: "19",
      discount_factor: 1,
      lines: [{ name: "Kurti", hsn: "6204", qty: 2, line_total: 1050, gst_rate_pct: 5 }]
    },
    {
      invoice_no: "TK002/2627/2",
      invoice_date: "2026-10-09",
      order_no: "TK-2222-2222",
      cancelled: false,
      pos_code: "18",
      discount_factor: 0.9,
      lines: [{ name: "Speaker", hsn: "8518", qty: 1, line_total: 1180, gst_rate_pct: 18 }]
    },
    {
      invoice_no: "TK002/2627/3",
      invoice_date: "2026-10-20",
      order_no: "TK-3333-3333",
      cancelled: true,
      pos_code: "19",
      discount_factor: 1,
      lines: [{ name: "Kurti", hsn: "6204", qty: 1, line_total: 525, gst_rate_pct: 5 }]
    }
  ],
  creditNotes: [
    {
      credit_note_no: "TK002/CN2627/1",
      credit_note_date: "2026-10-25",
      invoice_no: "TK002/2627/1",
      pos_code: "19",
      lines: [{ name: "Kurti", hsn: "6204", qty: 1, amount: 525, gst_rate_pct: 5 }]
    }
  ]
};

test("each invoice is split under the heads it was charged", () => {
  const s = buildGstStatement(base);
  const [a, b] = s.invoices;
  expect(a).toMatchObject({ invoice_no: "TK002/2627/1", taxable: 1000, cgst: 25, sgst: 25, igst: 0, value: 1050 });
  // ₹1,180 less 10% = ₹1,062, to Assam: IGST 162.
  expect(b).toMatchObject({ taxable: 900, igst: 162, cgst: 0, value: 1062 });
});

test("a cancelled invoice is listed but adds nothing", () => {
  const s = buildGstStatement(base);
  expect(s.invoices[2].cancelled).toBe(true);
  expect(s.totals.taxable).toBe(1900);
  expect(s.byPlaceAndRate.map(r => [r.pos_code, r.rate, r.taxable])).toEqual([
    ["18", 18, 900],
    ["19", 5, 1000]
  ]);
});

test("credit notes come off by place and rate, and the net is shown", () => {
  const s = buildGstStatement(base);
  expect(s.creditByPlaceAndRate).toEqual([{ pos_code: "19", rate: 5, taxable: 500, cgst: 12.5, sgst: 12.5, igst: 0 }]);
  expect(s.net).toMatchObject({ taxable: 1400, cgst: 12.5, sgst: 12.5, igst: 162 });
});

test("HSN summary per code and rate, cancelled left out", () => {
  const s = buildGstStatement(base);
  expect(s.hsn).toEqual([
    { hsn: "6204", rate: 5, qty: 2, taxable: 1000, cgst: 25, sgst: 25, igst: 0 },
    { hsn: "8518", rate: 18, qty: 1, taxable: 900, cgst: 0, sgst: 0, igst: 162 }
  ]);
});

test("documents issued: first and last number, how many, how many cancelled", () => {
  const s = buildGstStatement(base);
  expect(s.documents.invoices).toEqual({ from: "TK002/2627/1", to: "TK002/2627/3", total: 3, cancelled: 1 });
  expect(s.documents.creditNotes).toEqual({ from: "TK002/CN2627/1", to: "TK002/CN2627/1", total: 1, cancelled: 0 });
});

test("numbers sort by their running number, not as text", () => {
  const ten = Array.from({ length: 10 }, (_, i) => ({
    ...base.invoices[0],
    invoice_no: `TK002/2627/${i + 1}`
  })).reverse();
  const s = buildGstStatement({ ...base, invoices: ten, creditNotes: [] });
  expect(s.documents.invoices).toMatchObject({ from: "TK002/2627/1", to: "TK002/2627/10" });
  expect(s.invoices[0].invoice_no).toBe("TK002/2627/1");
});

test("a seller who may not charge GST: values, no tax", () => {
  const s = buildGstStatement({ ...base, chargesGst: false });
  expect(s.invoices[0]).toMatchObject({ taxable: 1050, cgst: 0, sgst: 0, igst: 0, value: 1050 });
  expect(s.totals).toMatchObject({ taxable: 2112, cgst: 0, igst: 0 });
});

test("each document is taxed as the supplier frozen on it, not as the seller is today", () => {
  // The seller has registered since: today they charge GST from West Bengal.
  // Their first invoice was a bill of supply, issued before registration.
  const s = buildGstStatement({
    ...base,
    invoices: [{ ...base.invoices[0], supplier: { chargesGst: false, state: "19" } }, base.invoices[1]],
    creditNotes: [{ ...base.creditNotes[0], supplier: { chargesGst: false, state: "19" } }]
  });
  expect(s.invoices[0]).toMatchObject({ taxable: 1050, cgst: 0, sgst: 0, igst: 0, value: 1050 });
  // No frozen block: the seller as they are now.
  expect(s.invoices[1]).toMatchObject({ taxable: 900, igst: 162 });
  expect(s.creditNotes[0]).toMatchObject({ taxable: 525, cgst: 0, sgst: 0 });
  expect(s.csvRows[0][0]).toBe("Bill of supply");
  expect(s.csvRows[1][0]).toBe("Invoice");
  expect(s.hsn.find(h => h.hsn === "6204")).toMatchObject({ rate: 0, taxable: 1050, cgst: 0 });
});

test("a frozen supplier in another state moves the heads to IGST", () => {
  // Issued from Assam (18) to West Bengal (19), though the seller is in WB today.
  const s = buildGstStatement({
    ...base,
    invoices: [{ ...base.invoices[0], supplier: { chargesGst: true, state: "18" } }],
    creditNotes: []
  });
  expect(s.invoices[0]).toMatchObject({ taxable: 1000, igst: 50, cgst: 0, sgst: 0 });
});

test("the CSV has one row per invoice line, quoted where it must be", () => {
  const csv = statementCsv(buildGstStatement(base));
  // lib/csv puts a BOM first so Excel reads ₹ and names right.
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  const rows = csv.slice(1).split("\r\n");
  expect(rows[0]).toBe(
    "Document,Number,Date,Order,Status,Place of supply,HSN,Item,Qty,GST rate %,Taxable value,CGST,SGST,IGST,Value,Buyer GSTIN,GSTR-1 table"
  );
  expect(rows).toHaveLength(1 + 3 + 1);
  expect(rows[1]).toBe("Invoice,TK002/2627/1,2026-10-03,TK-1111-1111,Issued,19-West Bengal,6204,Kurti,2,5,1000,25,25,0,1050,,7 (B2C)");
  expect(rows[4].startsWith("Credit note,TK002/CN2627/1,2026-10-25")).toBe(true);
});

test.describe("which GSTR-1 table each document goes in", () => {
  const BUYER = "29AAFCC9980MZZT";
  const inv = base.invoices[0];

  test("an invoice with the buyer's GSTIN is B2B (Table 4), not in the consumer figures", () => {
    const s = buildGstStatement({ ...base, invoices: [{ ...inv, buyer_gstin: BUYER }, base.invoices[1]], creditNotes: [] });
    expect(s.b2b).toEqual([
      { buyer_gstin: BUYER, invoice_no: "TK002/2627/1", invoice_date: "2026-10-03", order_no: "TK-1111-1111", value: 1050, pos_code: "19", rate: 5, taxable: 1000, cgst: 25, sgst: 25, igst: 0 }
    ]);
    expect(s.byPlaceAndRate.map(r => r.pos_code)).toEqual(["18"]);
    expect(s.invoices[0].gstr1_table).toBe("4 (B2B)");
    // Table 14 is every supply through Tweekart, B2B included.
    expect(s.net.taxable).toBe(1900);
  });

  test("a bill of supply is never B2B, whoever the buyer is", () => {
    const s = buildGstStatement({ ...base, chargesGst: false, invoices: [{ ...inv, buyer_gstin: BUYER }], creditNotes: [] });
    expect(s.b2b).toEqual([]);
    expect(s.invoices[0].gstr1_table).toBe("Bill of supply");
  });

  test("another state, no buyer GSTIN, over ₹1 lakh: B2C large (Table 5)", () => {
    const big = { ...inv, invoice_no: "TK002/2627/4", pos_code: "18", lines: [{ name: "Laptop", hsn: "8471", qty: 1, line_total: 118_000, gst_rate_pct: 18 }] };
    const s = buildGstStatement({ ...base, invoices: [big], creditNotes: [] });
    expect(s.b2cl).toEqual([
      { invoice_no: "TK002/2627/4", invoice_date: "2026-10-03", order_no: "TK-1111-1111", value: 118_000, pos_code: "18", rate: 18, taxable: 100_000, cgst: 0, sgst: 0, igst: 18_000 }
    ]);
    expect(s.byPlaceAndRate).toEqual([]);
    expect(s.invoices[0].gstr1_table).toBe("5 (B2C large)");
  });

  test("exactly ₹1 lakh, or within the state, stays in Table 7", () => {
    const at = { ...inv, pos_code: "18", lines: [{ name: "TV", hsn: "8528", qty: 1, line_total: 100_000, gst_rate_pct: 18 }] };
    const local = { ...inv, invoice_no: "TK002/2627/5", lines: [{ name: "TV", hsn: "8528", qty: 1, line_total: 150_000, gst_rate_pct: 18 }] };
    const s = buildGstStatement({ ...base, invoices: [at, local], creditNotes: [] });
    expect(s.b2cl).toEqual([]);
    expect(s.invoices.map(i => i.gstr1_table)).toEqual(["7 (B2C)", "7 (B2C)"]);
  });

  test("a credit note to a registered buyer is Table 9B; the consumer net leaves it out", () => {
    const s = buildGstStatement({ ...base, creditNotes: [{ ...base.creditNotes[0], buyer_gstin: BUYER }] });
    expect(s.cdnr).toEqual([
      { buyer_gstin: BUYER, credit_note_no: "TK002/CN2627/1", credit_note_date: "2026-10-25", invoice_no: "TK002/2627/1", value: 525, pos_code: "19", rate: 5, taxable: 500, cgst: 12.5, sgst: 12.5, igst: 0 }
    ]);
    expect(s.creditByPlaceAndRate).toEqual([]);
    expect(s.b2cNet).toMatchObject({ taxable: 1900 });
    expect(s.net).toMatchObject({ taxable: 1400 });
  });

  test("the consumer net is Table 7 less consumer credit notes", () => {
    const s = buildGstStatement(base);
    expect(s.b2cNet).toEqual({ taxable: 1400, cgst: 12.5, sgst: 12.5, igst: 162 });
  });

  test("the CSV says which table and carries the buyer's GSTIN", () => {
    const s = buildGstStatement({ ...base, invoices: [{ ...inv, buyer_gstin: BUYER }], creditNotes: [] });
    expect(s.csvRows[0].slice(-2)).toEqual([BUYER, "4 (B2B)"]);
  });
});

test("a month is its India-time calendar days", () => {
  expect(monthRange("2026-10")).toEqual({ from: "2026-10-01", to: "2026-10-31", label: "October 2026" });
  expect(monthRange("2027-02")).toMatchObject({ to: "2027-02-28" });
  expect(monthRange("2026-13")).toBeNull();
  expect(monthRange("nonsense")).toBeNull();
});

test.describe("the statement as an Excel workbook", () => {
  const meta = {
    sellerName: "Kurti House",
    sellerGstin: "19AAAAA0000A1Z5",
    operatorGstin: null,
    monthLabel: "October 2026",
    financialYear: "2026-27",
    tcs: { parcels: 2, taxable: 1900, tcs: 9.5 }
  };

  test("one sheet per GSTR-1 table, plus a summary and every line", () => {
    const sheets = statementWorkbook(buildGstStatement(base), meta);
    expect(sheets.map(s => s.name)).toEqual([
      "Summary",
      "Table 7 B2C",
      "Table 4 B2B",
      "Table 5 B2C large",
      "Table 9B registered CN",
      "Table 12 HSN",
      "Table 13 documents",
      "Lines"
    ]);
    expect(sheets.slice(1).every(s => s.header)).toBe(true);
  });

  test("Table 7 is net of consumer credit notes, per place and rate", () => {
    const t7 = statementWorkbook(buildGstStatement(base), meta)[1];
    expect(t7.rows[0][0]).toBe("Place of supply");
    expect(t7.rows.slice(1)).toEqual([
      ["18-Assam", 18, 900, 0, 0, 162, 0, 0, 0, 0, 900, 0, 0, 162],
      ["19-West Bengal", 5, 1000, 25, 25, 0, 500, 12.5, 12.5, 0, 500, 12.5, 12.5, 0]
    ]);
  });

  test("the summary carries Table 14 against Tweekart's GSTIN, and the TCS", () => {
    const sum = statementWorkbook(buildGstStatement(base), meta)[0].rows;
    const find = (label: string) => sum.find(r => r[0] === label);
    expect(find("Tweekart's GSTIN (Table 14)")?.[1]).toBe("Not available yet");
    expect(find("Table 14 — net taxable value")?.[1]).toBe(1400);
    expect(find("TCS withheld")?.[1]).toBe(9.5);
  });

  test("the lines sheet is the CSV's rows under the same header", () => {
    const s = buildGstStatement(base);
    const lines = statementWorkbook(s, meta).at(-1)!;
    expect(lines.rows[0]).toEqual(STATEMENT_LINE_HEADER);
    expect(lines.rows.slice(1)).toEqual(s.csvRows);
  });
});
