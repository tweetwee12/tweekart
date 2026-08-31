import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { deleteGstRateReference } from "@/features/admin/server/gstRates";

// DELETE /api/admin/gst-rates/[chapter]
export async function DELETE(_req: Request, { params }: { params: Promise<{ chapter: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });

  const { chapter } = await params;
  const result = await deleteGstRateReference(chapter);
  if (!result.ok) return NextResponse.json(result, { status: 400 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "gst_rate_reference",
    entity_id: null,
    action: "gst_rate_delete",
    payload: { hsn_chapter: chapter }
  });

  return NextResponse.json({ ok: true });
}
