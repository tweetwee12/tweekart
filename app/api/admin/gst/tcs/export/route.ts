import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { denyResponse } from "@/lib/api-guard";
import { getTcsLedger } from "@/features/admin/server/tcsLedger";
import { csvCell } from "@/features/notifications/push-analytics";
import { parseTcsQuery } from "@/features/admin/tcs-query";

// GET /api/admin/gst/tcs/export?y=2026&m=10&scope=delivered&seller=<id>&pos=19
//
// The TCS ledger as a spreadsheet, filtered exactly like the page. It carries
// every seller's GSTIN and turnover, so the download is audit-logged.
export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const q = parseTcsQuery(Object.fromEntries(new URL(req.url).searchParams));
  const ledger = await getTcsLedger({ period: q.period, scope: q.scope, sellerId: q.seller, pos: q.pos });

  const out: unknown[][] = [
    [
      "Order",
      "Seller",
      "Seller code",
      "GSTIN",
      "Place of supply",
      "Parcel status",
      "Placed (IST)",
      "Delivered (IST)",
      "Taxable value",
      "TCS rate",
      "TCS",
      "Returns (taxable)",
      "Net",
      "Posted to ledger"
    ],
    ...ledger.rows.map(r => [
      r.order_no,
      r.business_name,
      r.seller_code ?? "",
      r.gstin ?? "NO GSTIN",
      r.pos_code ? `${r.pos_code} ${r.pos_label}` : "Unmapped",
      r.status,
      ist(r.placed_at),
      ist(r.delivered_at),
      r.taxable,
      r.rate,
      r.tcs,
      r.returns_taxable,
      Math.round((r.taxable - r.returns_taxable) * 100) / 100,
      r.posted_at ? ist(r.posted_at) : "Not yet"
    ])
  ];
  const csv = "﻿" + out.map(r => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "tcs_ledger",
    entity_id: null,
    action: "export",
    payload: { period: `${q.period.year}-${q.period.month}`, scope: q.scope, seller: q.seller, pos: q.pos, rows: ledger.rows.length }
  });

  const name = `tweekart-tcs-${q.period.year}-${String(q.period.month).padStart(2, "0")}-${q.scope}.csv`;
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store"
    }
  });
}

function ist(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "";
}
