import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { recordFirebaseVerifiedPhone } from "@/features/checkout/phone";

// POST /api/checkout/phone/verify  { idToken, phone }
// The OTP send + 6-digit code check happen client-side via Firebase Phone Auth.
// This route validates the resulting Firebase ID token (Admin SDK) and records
// the verified number against the logged-in user.
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "unauthenticated" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const idToken = String(body?.idToken ?? "");
  const phone = String(body?.phone ?? "");
  if (!idToken) return NextResponse.json({ ok: false, reason: "invalid_token" }, { status: 400 });

  const result = await recordFirebaseVerifiedPhone(userId, idToken, phone);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
