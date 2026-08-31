import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest, mergeGuestCart } from "@/features/cart/server";

// POST /api/cart/merge  { lines: [{product_id, qty}] }
// Called by the client immediately after login with the guest cart from localStorage.
// The client clears localStorage on success.
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const lines = Array.isArray(body?.lines) ? body.lines : [];
  return NextResponse.json({ ok: true, cart: await mergeGuestCart(userId, lines) });
}
