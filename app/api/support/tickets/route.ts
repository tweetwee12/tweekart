import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { createTicket } from "@/features/support/server";

// POST /api/support/tickets  { order_id?, topic, subject, body }
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const result = await createTicket(userId, {
    order_id: typeof body?.order_id === "string" && body.order_id ? body.order_id : null,
    topic: String(body?.topic ?? ""),
    subject: String(body?.subject ?? ""),
    body: String(body?.body ?? "")
  });
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
