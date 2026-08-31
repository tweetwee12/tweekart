import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { unauthorizedJSON } from "@/lib/api-guard";
import { listWishlistProducts } from "@/features/wishlist/server";

// GET /api/wishlist/products — hydrated wishlist (product cards), for
// clients that need more than the bare id list from GET /api/wishlist (e.g.
// a native app rendering a wishlist screen without a per-id product fetch).
export async function GET(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return unauthorizedJSON();
  return NextResponse.json({ items: await listWishlistProducts(userId) });
}
