import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { denyResponse } from "@/lib/api-guard";
import { getInvoiceRegister } from "@/features/admin/server/invoiceRegister";
import { csvCell } from "@/features/notifications/push-analytics";
import { filterRegister, parseRegisterQuery } from "@/lib/gst/invoice-register";
import { posLabel } from "@/lib/gst-state-codes";

// GET /api/admin/gst/invoices/export?month=2026-10&kind=&seller=&q=
//
// The invoice register as a spreadsheet, filtered exactly like the page. It
// carries every seller's turnover and buyers' GSTINs, so it is audit-logged.
export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const q = parseRegisterQuery(Object.fromEntries(new URL(req.url).searchParams));
  const register = await getInvoiceRegister(q.month);
  if (!register.available) return NextResponse.json({ ok: false, reason: "not_set_up" }, { status: 503 });
  const rows = filterRegister(register.rows, q);

  const header = [
    "Document",
    "Number",
    "Date",
    "Status",
    "Against invoice",
    "Order",
    "Seller",
    "Seller GSTIN",
    "Buyer GSTIN",
    "Place of supply",
    "GSTR-1 table",
    "Taxable",
    "CGST",
    "SGST",
    "IGST",
    "Value"
  ];
  const cell = (v: string | number | null) => (typeof v === "number" ? String(v) : csvCell(v));
  const body = rows.map(r =>
    [
      r.kind === "invoice" ? "Invoice" : "Credit note",
      r.number,
      r.date,
      r.cancelled ? "Cancelled" : "Issued",
      r.against,
      r.order_no,
      r.seller_name,
      r.seller_gstin ?? "NO GSTIN",
      r.buyer_gstin,
      r.pos_code ? posLabel(r.pos_code) : "Unknown",
      r.gstr1_table,
      r.taxable,
      r.cgst,
      r.sgst,
      r.igst,
      r.value
    ]
      .map(cell)
      .join(",")
  );
  const csv = "﻿" + [header.join(","), ...body].join("\r\n") + "\r\n";

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "invoice_register",
    entity_id: null,
    action: "export",
    payload: { month: q.month, kind: q.kind, seller: q.seller, q: q.q, rows: rows.length }
  });

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="tweekart-invoice-register-${q.month}.csv"`,
      "Cache-Control": "no-store"
    }
  });
}
