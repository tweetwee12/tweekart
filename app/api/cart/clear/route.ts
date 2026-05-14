import { NextResponse } from "next/server";
import { clearDbCart, getAuthUserId, validateGuestCart } from "@/features/cart/server";

// POST /api/cart/clear
export async function POST() {
  const userId = await getAuthUserId();
  if (!userId) return NextResponse.json({ ok: true, cart: await validateGuestCart([]) });
  return NextResponse.json({ ok: true, cart: await clearDbCart(userId) });
}
