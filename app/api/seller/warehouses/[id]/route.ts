import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { denyResponse } from "@/lib/api-guard";
import { removeWarehouse, updateWarehouse } from "@/features/shipping/warehouses";

// PATCH  /api/seller/warehouses/:id { label, line1, city, state, pincode } — edit
// DELETE /api/seller/warehouses/:id — stop shipping from it (not the main one)
// Scoped to the signed-in seller: an id that is not theirs is "not found".
const ID = /^[0-9a-f-]{36}$/i;

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });
  const { id } = await params;
  if (!ID.test(id)) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const result = await updateWarehouse(auth.userId, id, {
    label: String(body.label ?? ""),
    line1: String(body.line1 ?? ""),
    city: String(body.city ?? ""),
    state: String(body.state ?? ""),
    pincode: String(body.pincode ?? "")
  });
  if (result.ok) return NextResponse.json(result);
  const status = result.reason === "invalid" ? 400 : result.reason === "pickup_not_serviceable" ? 409 : result.reason === "not_found" ? 404 : 500;
  return NextResponse.json(result, { status });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });
  const { id } = await params;
  if (!ID.test(id)) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  const result = await removeWarehouse(auth.userId, id);
  if (result.ok) return NextResponse.json(result);
  return NextResponse.json(result, { status: result.reason === "not_found" ? 404 : 409 });
}
