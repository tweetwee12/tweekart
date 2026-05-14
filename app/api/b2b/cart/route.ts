import { NextResponse } from "next/server";
import { requireB2BUser } from "@/features/b2b/auth";
import { readB2BCart, upsertB2BLine } from "@/features/b2b/cart";

export async function GET() {
  const auth = await requireB2BUser();
  if (!auth.ok) return NextResponse.json({ reason: auth.reason }, { status: 403 });
  return NextResponse.json(await readB2BCart(auth.userId));
}

// POST /api/b2b/cart  { product_id, qty }
export async function POST(req: Request) {
  const auth = await requireB2BUser();
  if (!auth.ok) return NextResponse.json({ reason: auth.reason }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const productId = String(body?.product_id ?? "");
  const qty = Math.floor(Number(body?.qty ?? 0));
  if (!productId || !Number.isFinite(qty)) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }
  const cart = await upsertB2BLine(auth.userId, productId, qty);
  return NextResponse.json({ ok: true, cart });
}
