import { NextResponse } from "next/server";
import { validateGuestCart } from "@/features/cart/server";

// POST /api/cart/validate — guest carts hydrate via this endpoint.
// Body: { lines: [{ product_id, qty }] }
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const lines = Array.isArray(body?.lines) ? body.lines : [];
  const appliedCode = typeof body?.applied_code === "string" ? body.applied_code : null;
  return NextResponse.json(await validateGuestCart(lines, appliedCode));
}
