import { expect, test } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { buildXlsx, columnName } from "@/lib/xlsx";

// The minimal .xlsx writer behind the seller's GST statement download. Pure —
// unzips what it wrote and reads the XML back.

function open(bytes: Uint8Array) {
  const files = unzipSync(bytes);
  const text = (name: string) => strFromU8(files[name]);
  return { files, text };
}

test("column letters run A..Z, AA..", () => {
  expect([0, 25, 26, 27, 51, 52, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "AB", "AZ", "BA", "ZZ", "AAA"]);
});

test("a workbook has the parts Excel needs, one sheet file per sheet", () => {
  const { files, text } = open(
    buildXlsx([
      { name: "Summary", rows: [["a", 1]] },
      { name: "Lines", rows: [["b"]] }
    ])
  );
  for (const f of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]) {
    expect(files[f], f).toBeTruthy();
  }
  expect(text("xl/workbook.xml")).toContain('<sheet name="Summary" sheetId="1" r:id="rId1"/>');
  expect(text("xl/workbook.xml")).toContain('<sheet name="Lines" sheetId="2" r:id="rId2"/>');
  expect(text("[Content_Types].xml")).toContain('PartName="/xl/worksheets/sheet2.xml"');
});

test("numbers are numbers, text is inline text, and blanks are left out", () => {
  const { text } = open(buildXlsx([{ name: "S", rows: [["Taxable", 1234.5, null, ""], [0, -12, undefined, "x"]] }]));
  const xml = text("xl/worksheets/sheet1.xml");
  expect(xml).toContain('<c r="A1" t="inlineStr"><is><t xml:space="preserve">Taxable</t></is></c>');
  expect(xml).toContain('<c r="B1"><v>1234.5</v></c>');
  expect(xml).toContain('<c r="A2"><v>0</v></c>');
  expect(xml).toContain('<c r="B2"><v>-12</v></c>');
  expect(xml).not.toContain('r="C1"');
  expect(xml).not.toContain('r="D1"');
  expect(xml).toContain('<c r="D2" t="inlineStr">');
});

test("text that looks like a formula stays text", () => {
  const { text } = open(buildXlsx([{ name: "S", rows: [["=HYPERLINK(\"x\")"]] }]));
  const xml = text("xl/worksheets/sheet1.xml");
  expect(xml).toContain("<t xml:space=\"preserve\">=HYPERLINK(&quot;x&quot;)</t>");
  expect(xml).not.toContain("<f>");
});

test("XML specials are escaped and control characters dropped", () => {
  const { text } = open(buildXlsx([{ name: "S", rows: [["A & B <c> \u0001ok\ttab"]] }]));
  expect(text("xl/worksheets/sheet1.xml")).toContain("A &amp; B &lt;c&gt; ok\ttab");
});

test("a header row is bold and frozen", () => {
  const { text } = open(buildXlsx([{ name: "S", header: true, rows: [["Head"], ["body"]] }]));
  const xml = text("xl/worksheets/sheet1.xml");
  expect(xml).toContain('<c r="A1" s="1" t="inlineStr">');
  expect(xml).toContain('<c r="A2" t="inlineStr">');
  expect(xml).toContain('state="frozen"');
});

test("sheet names are made legal and unique", () => {
  const { text } = open(
    buildXlsx([
      { name: "B2B [Table 4]: buyers / registered", rows: [] },
      { name: "B2B [Table 4]: buyers / registered", rows: [] },
      { name: "", rows: [] }
    ])
  );
  const wb = text("xl/workbook.xml");
  const names = [...wb.matchAll(/<sheet name="([^"]+)"/g)].map(m => m[1]);
  expect(names).toHaveLength(3);
  expect(new Set(names).size).toBe(3);
  for (const n of names) {
    expect(n.length).toBeLessThanOrEqual(31);
    expect(n).not.toMatch(/[\[\]:*?/\\]/);
    expect(n.length).toBeGreaterThan(0);
  }
});
