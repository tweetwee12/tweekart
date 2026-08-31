import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { listWishlistIds, toggleWishlist } from "@/features/wishlist/server";

export async function GET(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ids: [] });
  return NextResponse.json({ ids: await listWishlistIds(userId) });
}

// POST /api/wishlist  { product_id }
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const productId = String(body?.product_id ?? "");
  if (!productId) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  return NextResponse.json({ ok: true, ...(await toggleWishlist(userId, productId)) });
}
