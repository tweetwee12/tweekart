import { NextResponse } from "next/server";
import { getAuthUserId } from "@/features/cart/server";
import { verifyChallenge } from "@/features/checkout/phone";

// POST /api/checkout/phone/verify-otp  { phone, code }
export async function POST(req: Request) {
  const userId = await getAuthUserId();
  if (!userId) return NextResponse.json({ ok: false, reason: "unauthenticated" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const phone = String(body?.phone ?? "");
  const code = String(body?.code ?? "").replace(/\D/g, "").slice(0, 6);
  const result = await verifyChallenge(userId, phone, code);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
