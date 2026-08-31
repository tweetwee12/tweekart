import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { upsertCategoryAttribute } from "@/features/admin/server/categoryAttributes";

// POST /api/admin/categories/attributes  { category_id, name, values: string[] | string }
// Create-or-update: same (category_id, name) pair updates the existing row's values.
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const values = Array.isArray(body?.values)
    ? body.values
    : String(body?.values ?? "").split(",");

  const result = await upsertCategoryAttribute({
    category_id: String(body?.category_id ?? ""),
    name: String(body?.name ?? ""),
    values
  });
  if (!result.ok) return NextResponse.json(result, { status: 400 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "category",
    entity_id: body?.category_id ?? null,
    action: "attribute_upsert",
    payload: { name: body?.name, values }
  });
  return NextResponse.json({ ok: true, id: result.id });
}
