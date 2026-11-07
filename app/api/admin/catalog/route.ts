import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { createCatalogProduct } from "@/features/admin/catalog";
import { validateCatalogProductDraft } from "@/features/admin/catalog-types";
import { hsnMasterError } from "@/features/hsn/master";
import { writeAuditLog } from "@/features/admin/audit";

export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const v = validateCatalogProductDraft(body);
  if (!v.ok) return NextResponse.json({ ok: false, errors: v.errors }, { status: 400 });
  // Only a code from the CBIC master: listings made from this template print it on tax invoices.
  const hsnError = await hsnMasterError(v.value.hsn_code);
  if (hsnError) return NextResponse.json({ ok: false, errors: { hsn_code: hsnError } }, { status: 400 });
  const { id } = await createCatalogProduct(v.value);
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "catalog_product",
    entity_id: id,
    action: "catalog_create",
    payload: { name: v.value.name, hsn_code: v.value.hsn_code }
  });
  return NextResponse.json({ ok: true, id });
}
