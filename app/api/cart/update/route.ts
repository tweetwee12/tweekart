import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest, updateDbCartQty, validateGuestCart } from "@/features/cart/server";

// POST /api/cart/update  { product_id, qty, guest_lines? }
// qty <= 0 removes the item.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const productId = String(body?.product_id ?? "");
  const variantId = typeof body?.variant_id === "string" && body.variant_id ? body.variant_id : null;
  const qty = Math.floor(Number(body?.qty ?? 0));
  if (!productId || !Number.isFinite(qty)) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }

  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) {
    const lines = Array.isArray(body?.guest_lines) ? body.guest_lines : [];
    return NextResponse.json({ ok: true, cart: await validateGuestCart(lines) });
  }

  const result = await updateDbCartQty(userId, productId, qty, variantId);
  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
