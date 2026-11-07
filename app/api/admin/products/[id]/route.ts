import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { softDeleteAdminProduct, updateAdminProduct } from "@/features/admin/server";
import { writeAuditLog } from "@/features/admin/audit";
import { validateProductDraft } from "@/features/seller/types";
import { hsnMasterError } from "@/features/hsn/master";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  const { id } = await params;

  const body = await req.json().catch(() => ({}));
  const result = validateProductDraft(body);
  if (!result.ok) return NextResponse.json({ ok: false, errors: result.errors }, { status: 400 });
  // Only a code from the CBIC master: it prints on tax invoices.
  const hsnError = await hsnMasterError(result.value.hsn_code);
  if (hsnError) return NextResponse.json({ ok: false, errors: { hsn_code: hsnError } }, { status: 400 });

  const flags = {
    cod_available: typeof body?.cod_available === "boolean" ? body.cod_available : undefined,
    visible: typeof body?.visible === "boolean" ? body.visible : undefined
  };

  await updateAdminProduct(id, result.value, flags, { allowBrandCreate: true });
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "product",
    entity_id: id,
    action: "product_update",
    payload: {
      name: result.value.name,
      cod_available: flags.cod_available ?? null,
      visible: flags.visible ?? null
    }
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  const { id } = await params;

  await softDeleteAdminProduct(id);
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "product",
    entity_id: id,
    action: "product_delete",
    payload: { kind: "soft", method: "visibility_off" }
  });
  return NextResponse.json({ ok: true });
}
