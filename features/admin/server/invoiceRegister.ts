import "server-only";
import { loadGstDocuments } from "@/features/seller/gst-statement";
import { buildGstStatement, monthRange } from "@/lib/gst-statement";
import { numberingGaps, type NumberingGap, type RegisterRow } from "@/lib/gst/invoice-register";

/**
 * Admin → GST → Invoice register: every seller's invoices and credit notes
 * dated in a month, each taxed exactly as the seller's own statement taxes it
 * (the same loader and lib/gst-statement.ts), so the register, the seller's
 * statement and the documents themselves cannot disagree.
 *
 * Invoices are derived from frozen data (106/107), so there is nothing to
 * "regenerate": a document page renders from what was frozen when it was
 * numbered. A cancelled parcel keeps its number as a cancelled invoice.
 */

export type InvoiceRegister = {
  available: boolean;
  rows: RegisterRow[];
  sellers: Array<{ id: string; name: string }>;
  gaps: Array<NumberingGap & { seller_id: string; seller_name: string }>;
};

export async function getInvoiceRegister(month: string): Promise<InvoiceRegister> {
  const range = monthRange(month);
  if (!range) return { available: true, rows: [], sellers: [], gaps: [] };
  const docs = await loadGstDocuments(range, null);
  if (!docs.available) return { available: false, rows: [], sellers: [], gaps: [] };

  const rows: RegisterRow[] = [];
  const gaps: InvoiceRegister["gaps"] = [];
  for (const [sellerId, input] of docs.inputs) {
    const who = docs.identities.get(sellerId);
    const seller_name = who?.name ?? "Unknown seller";
    const seller_gstin = who?.gstin ?? null;
    const s = buildGstStatement(input);
    for (const i of s.invoices) {
      rows.push({
        kind: "invoice",
        id: null,
        order_id: i.order_id,
        order_no: i.order_no,
        seller_id: sellerId,
        seller_name,
        seller_gstin,
        number: i.invoice_no,
        date: i.invoice_date,
        against: null,
        cancelled: i.cancelled,
        pos_code: i.pos_code,
        buyer_gstin: i.buyer_gstin,
        gstr1_table: i.gstr1_table,
        taxable: i.taxable,
        cgst: i.cgst,
        sgst: i.sgst,
        igst: i.igst,
        value: i.value
      });
    }
    for (const c of s.creditNotes) {
      rows.push({
        kind: "credit_note",
        id: c.id,
        order_id: c.order_id,
        order_no: c.order_no ?? "",
        seller_id: sellerId,
        seller_name,
        seller_gstin,
        number: c.credit_note_no,
        date: c.credit_note_date,
        against: c.invoice_no,
        cancelled: false,
        pos_code: c.pos_code,
        buyer_gstin: c.buyer_gstin,
        gstr1_table: c.gstr1_table,
        taxable: c.taxable,
        cgst: c.cgst,
        sgst: c.sgst,
        igst: c.igst,
        value: c.value
      });
    }
    const docNumbers = [...s.invoices.map(i => i.invoice_no), ...s.creditNotes.map(c => c.credit_note_no)];
    for (const g of numberingGaps(docNumbers)) gaps.push({ ...g, seller_id: sellerId, seller_name });
  }

  rows.sort((a, b) => b.date.localeCompare(a.date) || a.seller_name.localeCompare(b.seller_name) || b.number.localeCompare(a.number, undefined, { numeric: true }));
  const sellers = [...docs.inputs.keys()]
    .map(id => ({ id, name: docs.identities.get(id)?.name ?? "Unknown seller" }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { available: true, rows, sellers, gaps };
}
