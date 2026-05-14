import { NextResponse } from "next/server";
import { getAuthUserId } from "@/features/cart/server";
import { submitSellerApplication } from "@/features/seller/server";

export async function POST(req: Request) {
  const userId = await getAuthUserId();
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (!body?.business_name || !body?.contact_phone || !body?.pickup_address) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }
  const result = await submitSellerApplication(userId, body);
  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
