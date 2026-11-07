import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { denyResponse } from "@/lib/api-guard";
import { addWarehouse, listWarehouses } from "@/features/shipping/warehouses";

// GET  /api/seller/warehouses             — the seller's active warehouses, main first
// POST /api/seller/warehouses { label, line1, city, state, pincode } — add one (109)
// Always the signed-in seller's own; a suspended seller reads but cannot add.
export async function GET() {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);
  return NextResponse.json({ ok: true, ...(await listWarehouses(auth.userId)) });
}

export async function POST(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const result = await addWarehouse(auth.userId, {
    label: String(body.label ?? ""),
    line1: String(body.line1 ?? ""),
    city: String(body.city ?? ""),
    state: String(body.state ?? ""),
    pincode: String(body.pincode ?? "")
  });
  if (result.ok) return NextResponse.json(result);
  const status = result.reason === "invalid" ? 400 : result.reason === "pickup_not_serviceable" ? 409 : result.reason === "too_many" ? 409 : result.reason === "not_set_up" ? 503 : 500;
  return NextResponse.json(result, { status });
}
