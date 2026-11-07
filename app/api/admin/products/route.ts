import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { createAdminProduct } from "@/features/admin/server";
import { writeAuditLog } from "@/features/admin/audit";
import { validateProductDraft } from "@/features/seller/types";
import { hsnMasterError } from "@/features/hsn/master";

export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const result = validateProductDraft(body);
  if (!result.ok) return NextResponse.json({ ok: false, errors: result.errors }, { status: 400 });
  // Only a code from the CBIC master: it prints on tax invoices.
  const hsnError = await hsnMasterError(result.value.hsn_code);
  if (hsnError) return NextResponse.json({ ok: false, errors: { hsn_code: hsnError } }, { status: 400 });

  const created = await createAdminProduct(auth.userId, result.value);
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "product",
    entity_id: created.id,
    action: "approve",
    payload: { source: "admin_create", category_slug: result.value.category_slug, name: result.value.name }
  });

  return NextResponse.json({ ok: true, ...created });
}
