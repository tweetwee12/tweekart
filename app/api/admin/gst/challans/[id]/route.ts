import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { denyResponse } from "@/lib/api-guard";
import { deleteChallan } from "@/features/admin/server/gstFilings";

// DELETE /api/admin/gst/challans/:id  { reason }
//
// For a challan keyed in by mistake. The whole row and the reason go into the
// audit log, which is then the only record it was ever entered.
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });

  const body = (await req.json().catch(() => ({}))) as { reason?: unknown };
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length < 5) return NextResponse.json({ ok: false, reason: "reason_required" }, { status: 400 });

  const result = await deleteChallan(id);
  if (!result.ok) {
    return NextResponse.json(result, { status: result.reason === "not_found" ? 404 : 503 });
  }

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "gst_challan",
    entity_id: id,
    action: "gst_challan_delete",
    payload: { reason: reason.slice(0, 1000), challan: result.row }
  });
  return NextResponse.json({ ok: true });
}
