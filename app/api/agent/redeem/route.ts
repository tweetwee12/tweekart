import { NextResponse } from "next/server";
import { getAuthUserId } from "@/features/cart/server";
import { redeemReferralCode } from "@/features/agent/server";

// POST /api/agent/redeem { code }
// Called from the B2B buyer signup flow. Self-referral is blocked server-side.
export async function POST(req: Request) {
  const userId = await getAuthUserId();
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const code = String(body?.code ?? "");
  if (!code) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  const result = await redeemReferralCode(userId, code);
  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
