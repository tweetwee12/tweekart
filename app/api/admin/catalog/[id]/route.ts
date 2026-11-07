import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { updateCatalogProduct } from "@/features/admin/catalog";
import { validateCatalogProductDraft } from "@/features/admin/catalog-types";
import { hsnMasterError } from "@/features/hsn/master";
import { writeAuditLog } from "@/features/admin/audit";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const v = validateCatalogProductDraft(body);
  if (!v.ok) return NextResponse.json({ ok: false, errors: v.errors }, { status: 400 });
  // Only a code from the CBIC master: listings made from this template print it on tax invoices.
  const hsnError = await hsnMasterError(v.value.hsn_code);
  if (hsnError) return NextResponse.json({ ok: false, errors: { hsn_code: hsnError } }, { status: 400 });
  await updateCatalogProduct(id, v.value);
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "catalog_product",
    entity_id: id,
    action: "catalog_update"
  });
  return NextResponse.json({ ok: true });
}
