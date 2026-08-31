import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest, removeFromDbCart, validateGuestCart } from "@/features/cart/server";

// POST /api/cart/remove  { product_id, guest_lines? }
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const productId = String(body?.product_id ?? "");
  const variantId = typeof body?.variant_id === "string" && body.variant_id ? body.variant_id : null;
  if (!productId) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }

  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) {
    const lines = Array.isArray(body?.guest_lines) ? body.guest_lines : [];
    return NextResponse.json({ ok: true, cart: await validateGuestCart(lines) });
  }

  return NextResponse.json({ ok: true, cart: await removeFromDbCart(userId, productId, variantId) });
}
