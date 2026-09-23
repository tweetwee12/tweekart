import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { listInvalidHsnListings, setListingHsn } from "@/features/admin/server/hsn";
import { writeAuditLog } from "@/features/admin/audit";

// GET /api/admin/hsn/listing — every listing whose HSN code is not in the
// master, with the evidence for a replacement.
export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  try {
    return NextResponse.json({ ok: true, items: await listInvalidHsnListings() });
  } catch (err) {
    return NextResponse.json({ ok: false, reason: (err as Error).message }, { status: 500 });
  }
}

// PUT /api/admin/hsn/listing  { product_id, hsn_code }
//
// Repoints one listing at a real HSN code. Writes `hsn_code` alone, so fixing
// a code cannot send a live listing back through review the way a full admin
// product edit would. Audit-logged with the code it replaced — an HSN change
// is a change to what goes on that product's invoices.
export async function PUT(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const productId = String(body?.product_id ?? "").trim();
  const code = String(body?.hsn_code ?? "").trim();
  const previous = String(body?.previous_code ?? "").trim() || null;
  if (!productId) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });

  const result = await setListingHsn(auth.userId, productId, code);
  if (!result.ok) return NextResponse.json(result, { status: 400 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "product",
    entity_id: productId,
    action: "hsn_rate_set",
    payload: { product_name: result.product_name, hsn_code: code, previous_code: previous, via: "invalid_code_fix" }
  });
  return NextResponse.json({ ok: true });
}
