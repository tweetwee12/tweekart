import { NextResponse } from "next/server";
import { requireB2BUser } from "@/features/b2b/auth";
import { createB2BOrder } from "@/features/b2b/checkout";

// POST /api/b2b/orders  { address_id }
export async function POST(req: Request) {
  const auth = await requireB2BUser();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: auth.reason }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const addressId = String(body?.address_id ?? "");
  if (!addressId) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  const result = await createB2BOrder(auth.userId, addressId);
  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
