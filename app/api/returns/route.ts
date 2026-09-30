import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { requestReturn } from "@/features/orders/server";
import { notifyReturnRequested } from "@/features/notifications/order-push";

// POST /api/returns  { order_id, reason, reason_code?, resolution?, item_ids?, photos?, refund_upi? }
// The optional fields (094) name the items, the reason, the evidence photos
// and — for cash on delivery — the UPI ID to refund to. Without them it is the
// old whole-order, free-text request, which the installed app still sends.
// Customer-initiated return request. Admin reviews via /admin/returns.
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const orderId = String(body?.order_id ?? "");
  const reason = String(body?.reason ?? "");
  if (!orderId) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  const result = await requestReturn(userId, orderId, {
    reason,
    reason_code: typeof body?.reason_code === "string" ? body.reason_code : null,
    resolution: typeof body?.resolution === "string" ? body.resolution : null,
    item_ids: Array.isArray(body?.item_ids) ? body.item_ids : null,
    photos: Array.isArray(body?.photos) ? body.photos : null,
    refund_upi: typeof body?.refund_upi === "string" ? body.refund_upi : null
  });
  if (result.ok) notifyReturnRequested(orderId);
  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
