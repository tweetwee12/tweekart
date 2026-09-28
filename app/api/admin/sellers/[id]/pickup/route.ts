import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { updateSellerPickup } from "@/features/shipping/pickup";

// PATCH /api/admin/sellers/[id]/pickup  { line1, city, state, pincode, pickup_alias?, courier_name? }
//
// The seller's live pickup address (migration 064) — where couriers collect
// their parcels. The application row is left alone: it records what was
// claimed at apply time.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));

  const draft = {
    line1: String(body?.line1 ?? ""),
    city: String(body?.city ?? ""),
    state: String(body?.state ?? ""),
    pincode: String(body?.pincode ?? ""),
    ...(typeof body?.pickup_alias === "string" ? { pickup_alias: body.pickup_alias as string } : {}),
    ...(typeof body?.courier_name === "string" ? { courier_name: body.courier_name as string } : {})
  };

  const result = await updateSellerPickup(id, draft);
  if (!result.ok) {
    const status = result.reason === "invalid" ? 400 : result.reason === "not_found" ? 404 : 500;
    return NextResponse.json(result, { status });
  }

  if (result.changed) {
    await writeAuditLog({
      actor_user_id: auth.userId,
      entity_type: "seller",
      entity_id: id,
      action: "pickup_address_update",
      payload: draft
    });
  }
  return NextResponse.json(result);
}
