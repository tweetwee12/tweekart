import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { denyResponse } from "@/lib/api-guard";
import { setFilingLock } from "@/features/admin/server/gstFilings";

// POST /api/admin/gst/filings/:id/lock  { locked: boolean, reason? }
//
// Unlocking a filed month lets its GSTR-8 draft change again, so it needs a
// written reason (5+ characters), and both directions are audit-logged.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });

  const body = (await req.json().catch(() => ({}))) as { locked?: unknown; reason?: unknown };
  if (typeof body.locked !== "boolean") return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  const reason = typeof body.reason === "string" ? body.reason : null;

  const result = await setFilingLock(auth.userId, id, body.locked, reason);
  if (!result.ok) {
    const status = result.reason === "not_found" ? 404 : result.reason === "not_set_up" ? 503 : 400;
    return NextResponse.json(result, { status });
  }

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "gst_filing",
    entity_id: id,
    action: body.locked ? "gst_period_lock" : "gst_period_unlock",
    payload: {
      state_code: result.row.state_code,
      period: `${result.row.period_year}-${String(result.row.period_month).padStart(2, "0")}`,
      arn: result.row.arn,
      reason
    }
  });
  return NextResponse.json({ ok: true, filing: result.row });
}
