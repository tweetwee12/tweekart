import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { denyResponse } from "@/lib/api-guard";
import { getReconciliation } from "@/features/admin/server/gstReconciliation";
import { ISSUE_LABEL } from "@/lib/gst/reconcile";
import { csvCell } from "@/features/notifications/push-analytics";

// GET /api/admin/gst/reconciliation/export — every mismatch as a spreadsheet,
// with the order or payout each one is about. Audit-logged: it names sellers
// and amounts.
export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);
  const rec = await getReconciliation();
  const rows: unknown[][] = [
    ["Severity", "Check", "Order", "Seller", "Payout", "Amount", "Detail"],
    ...rec.issues.map(i => [i.level, ISSUE_LABEL[i.code], i.order_no ?? "", i.seller_name ?? "", i.payout_id ?? "", i.amount ?? "", i.detail])
  ];
  const csv = "\uFEFF" + rows.map(r => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "tcs_ledger",
    entity_id: null,
    action: "export",
    payload: { report: "reconciliation", issues: rec.issues.length, parcels: rec.parcelsChecked }
  });
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="tweekart-reconciliation-${rec.generatedAt.slice(0, 10)}.csv"`,
      "Cache-Control": "no-store"
    }
  });
}
