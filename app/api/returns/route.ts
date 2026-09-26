import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { requestReturn } from "@/features/orders/server";
import { notifyReturnRequested } from "@/features/notifications/order-push";

// POST /api/returns  { order_id, reason }
// Customer-initiated return request. Admin reviews via /admin/returns.
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const orderId = String(body?.order_id ?? "");
  const reason = String(body?.reason ?? "");
  if (!orderId) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  const result = await requestReturn(userId, orderId, reason);
  if (result.ok) notifyReturnRequested(orderId);
  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
