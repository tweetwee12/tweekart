import { NextResponse } from "next/server";
import { addToDbCart, getAuthUserIdFromRequest, validateGuestCart } from "@/features/cart/server";

// POST /api/cart/add  { product_id, qty, guest_lines? }
// Auth: mutates DB cart. Guest: revalidates client-provided lines (client adds locally first).
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const productId = String(body?.product_id ?? "");
  const variantId = typeof body?.variant_id === "string" && body.variant_id ? body.variant_id : null;
  const qty = Math.floor(Number(body?.qty ?? 1));
  if (!productId || !Number.isFinite(qty) || qty < 1) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }

  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) {
    const lines = Array.isArray(body?.guest_lines) ? body.guest_lines : [];
    return NextResponse.json({ ok: true, cart: await validateGuestCart(lines) });
  }

  const result = await addToDbCart(userId, productId, qty, variantId);
  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
