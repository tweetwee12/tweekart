import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { deleteCategoryAttribute } from "@/features/admin/server/categoryAttributes";

// DELETE /api/admin/categories/attributes/[id]
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;

  const result = await deleteCategoryAttribute(id);
  if (!result.ok) return NextResponse.json(result, { status: 400 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "category",
    entity_id: null,
    action: "attribute_delete",
    payload: { attribute_id: id }
  });
  return NextResponse.json({ ok: true });
}
