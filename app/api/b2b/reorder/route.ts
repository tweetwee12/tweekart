import { NextResponse } from "next/server";
import { requireB2BUser } from "@/features/b2b/auth";
import { reorderIntoCart } from "@/features/b2b/portal";

// POST /api/b2b/reorder  { order_id }
export async function POST(req: Request) {
  const auth = await requireB2BUser();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: auth.reason }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const orderId = String(body?.order_id ?? "");
  if (!orderId) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  try {
    const result = await reorderIntoCart(auth.userId, orderId);
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json({ ok: false, reason: (e as Error).message }, { status: 404 });
  }
}
