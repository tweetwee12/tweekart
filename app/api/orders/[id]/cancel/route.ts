import { NextResponse } from "next/server";
import { getAuthUserId } from "@/features/cart/server";
import { cancelPendingOrder } from "@/features/orders/server";

// POST /api/orders/[id]/cancel
// Customer self-cancellation for pending_payment orders. The RPC restores
// reserved stock and clears expires_at so the expiry cron skips it.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const { id } = await params;
  const result = await cancelPendingOrder(userId, id);
  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
