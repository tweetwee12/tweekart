import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { unauthorizedJSON } from "@/lib/api-guard";
import { getUserOrderDetail } from "@/features/orders/server";

// GET /api/orders/[id]
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return unauthorizedJSON();

  const { id } = await params;
  const order = await getUserOrderDetail(userId, id);
  if (!order) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true, order });
}
