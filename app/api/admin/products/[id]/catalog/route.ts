import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { setCatalogTemplate } from "@/features/admin/server";
import { writeAuditLog } from "@/features/admin/audit";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  const { id } = await params;

  const body = await req.json().catch(() => ({}));
  const on = body?.on === true;

  const result = await setCatalogTemplate(id, on);
  if (!result.ok) {
    const status = result.reason === "not_found" ? 404 : 400;
    return NextResponse.json({ ok: false, reason: result.reason }, { status });
  }

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "product",
    entity_id: id,
    action: on ? "catalog_promote" : "catalog_unpromote"
  });
  return NextResponse.json({ ok: true, is_catalog_template: result.is_catalog_template });
}
