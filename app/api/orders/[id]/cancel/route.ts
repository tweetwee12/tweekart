import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { cancelPendingOrder, cancelPlacedOrder } from "@/features/orders/server";

// POST /api/orders/[id]/cancel
// Customer self-cancellation: an unpaid online order, or (094) a placed order
// the courier has not been booked for — refunded in full if it was prepaid.
// Response adds `refunded` (rupees) for the second case; old clients ignore it.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const { id } = await params;
  const unpaid = await cancelPendingOrder(userId, id);
  if (unpaid.ok) return NextResponse.json(unpaid);
  const placed = await cancelPlacedOrder(userId, id);
  return NextResponse.json(placed, { status: placed.ok ? 200 : 409 });
}
