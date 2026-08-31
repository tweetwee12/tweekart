import { NextResponse } from "next/server";
import { clearDbCart, getAuthUserIdFromRequest, validateGuestCart } from "@/features/cart/server";

// POST /api/cart/clear
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: true, cart: await validateGuestCart([]) });
  return NextResponse.json({ ok: true, cart: await clearDbCart(userId) });
}
