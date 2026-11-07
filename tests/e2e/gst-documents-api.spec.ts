import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

// The server side of a seller's GST documents (migration 106): who may see
// what, and the inputs that are refused. Nothing here books a courier or
// changes data — dev and prod share one database.

const NO_SUCH_ORDER = "00000000-0000-4000-8000-000000000003";
const NO_SUCH_NOTE = "00000000-0000-4000-8000-000000000004";

test.describe("signed out", () => {
  test("the GST statement CSV needs a seller", async ({ request }) => {
    const res = await request.get("/api/seller/gst/statement?month=2026-10");
    expect([401, 403]).toContain(res.status());
  });
});

test.describe("as a seller", () => {
  test.use({ storageState: storageStatePath("seller") });

  test("the statement CSV is the seller's own month, with its header row", async ({ request }) => {
    const res = await request.get("/api/seller/gst/statement?month=2026-10");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/csv");
    expect(res.headers()["content-disposition"]).toContain("tweekart-gst-statement-2026-10.csv");
    const body = (await res.text()).replace(/^﻿/, "");
    expect(body.split("\r\n")[0]).toBe(
      "Document,Number,Date,Order,Status,Place of supply,HSN,Item,Qty,GST rate %,Taxable value,CGST,SGST,IGST,Value"
    );
  });

  test("a month that is not YYYY-MM is refused", async ({ request }) => {
    const res = await request.get("/api/seller/gst/statement?month=october");
    expect(res.status()).toBe(400);
    expect((await res.json()).reason).toBe("invalid_month");
  });

  test("the GST statement page renders", async ({ page }) => {
    await page.goto("/seller/gst");
    await expect(page.getByRole("heading", { name: "GST statement" })).toBeVisible();
    await expect(page.getByText("Tweekart's GSTIN (GSTR-1 Table 14)")).toBeVisible();
  });

  test("an e-way bill number that is not 12 digits is refused before anything is booked", async ({ request }) => {
    const res = await request.post(`/api/seller/orders/${NO_SUCH_ORDER}/shipment`, { data: { ewbn: "12345" } });
    expect(res.status()).toBe(400);
    expect((await res.json()).reason).toBe("invalid_eway_bill");
  });

  test("a credit note that is not theirs is a 404", async ({ page }) => {
    const res = await page.goto(`/seller/sales/credit-notes/${NO_SUCH_NOTE}`);
    expect(res?.status()).toBe(404);
  });
});

test.describe("as a customer", () => {
  test.use({ storageState: storageStatePath("customer") });

  test("a credit note on an order that is not theirs is a 404", async ({ page }) => {
    const res = await page.goto(`/orders/${NO_SUCH_ORDER}/credit-notes/${NO_SUCH_NOTE}`);
    expect(res?.status()).toBe(404);
  });
});
