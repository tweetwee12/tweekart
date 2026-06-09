import { NextResponse } from "next/server";
import { getAuthUserId } from "@/features/cart/server";
import { createChallenge } from "@/features/checkout/phone";

// POST /api/checkout/phone/send-otp  { phone }
export async function POST(req: Request) {
  const userId = await getAuthUserId();
  if (!userId) return NextResponse.json({ ok: false, reason: "unauthenticated" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const phone = String(body?.phone ?? "");
  const result = await createChallenge(userId, phone);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
