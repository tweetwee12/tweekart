import { NextResponse } from "next/server";
import { getAuthUserId, readDbCart, validateGuestCart } from "@/features/cart/server";

// GET /api/cart
//   - Auth: returns user's DB cart (validated).
//   - Guest: must POST guest lines to /api/cart/validate. GET returns empty.
export async function GET() {
  const userId = await getAuthUserId();
  if (!userId) {
    return NextResponse.json(await validateGuestCart([]));
  }
  return NextResponse.json(await readDbCart(userId));
}
