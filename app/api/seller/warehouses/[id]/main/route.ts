import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { denyResponse } from "@/lib/api-guard";
import { setMainWarehouse } from "@/features/shipping/warehouses";

// POST /api/seller/warehouses/:id/main — make this the main warehouse (109).
// The main warehouse is the seller's pickup address: delivery charges at
// checkout are quoted from it, and parcels leave from it unless another
// warehouse is picked at "Ready to ship".
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  const result = await setMainWarehouse(auth.userId, id);
  if (result.ok) return NextResponse.json(result);
  const status = result.reason === "not_found" ? 404 : result.reason === "not_set_up" ? 503 : 409;
  return NextResponse.json(result, { status });
}
