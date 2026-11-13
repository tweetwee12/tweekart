import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { getTaxReport } from "@/features/finance/server";
import { csvCell } from "@/features/notifications/push-analytics";

// GET /api/admin/finance/tax-report?days=365 — CSV per seller per month of
// POSTING (when the settlement reached the seller ledger, which is when TDS
// under 194-O is deducted and GST TCS withheld): taxable value, TCS, TDS (Form
// 26Q), commission and the GST charged on it. GSTR-8 counts by delivery month
// instead — use Admin → GST for it.
export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: auth.reason }, { status: 403 });
  const days = Math.min(1095, Math.max(1, Number(new URL(req.url).searchParams.get("days")) || 365));
  const rows = await getTaxReport(days);
  const out: unknown[][] = [
    ["Month posted (IST)", "Seller", "PAN", "GSTIN", "Parcels", "Gross (incl. GST)", "Taxable value", "GST TCS withheld", "Income-tax TDS deducted (194-O)", "No TDS: within ₹5 lakh (individual/HUF)", "Commission", "GST on commission & fees"],
    ...rows.map(r => [r.month, r.business_name ?? r.seller_id, r.pan_number ?? "NO PAN", r.gst_number ?? "", r.parcels, r.gross, r.taxable, r.tcs, r.tds, r.tds_exempt_taxable, r.commission, r.gst_on_fees])
  ];
  const csv = "﻿" + out.map(r => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="tweekart-tds-tcs-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store"
    }
  });
}
