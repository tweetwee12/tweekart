import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { setCatalogProductActive } from "@/features/admin/catalog";
import { writeAuditLog } from "@/features/admin/audit";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const active = body?.active === true;
  await setCatalogProductActive(id, active);
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "catalog_product",
    entity_id: id,
    action: active ? "catalog_restore" : "catalog_retire"
  });
  return NextResponse.json({ ok: true, active });
}
