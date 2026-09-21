import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { confirmGstVerification, getGstVerification } from "@/features/seller/gst";
import { clientIp } from "@/lib/client-ip";

// GET  /api/seller/gst/verify  -> this account's verified GSTIN, if any.
// POST /api/seller/gst/verify  { otp }  -> step two: exchange the OTP for proof.
//
// The GSTIN is NOT a parameter here. It comes off the handshake row the OTP
// request created, so the code can only ever be spent on the GSTIN it was sent
// for.

export async function GET(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const verification = await getGstVerification(userId);
  return NextResponse.json({ ok: true, verification });
}

export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const result = await confirmGstVerification(userId, {
    otp: String(body?.otp ?? ""),
    ip: clientIp(req)
  });

  if (result.ok) return NextResponse.json(result);

  const status =
    result.reason === "already_verified" || result.reason === "gstin_taken"
      ? 409
      : result.reason === "upstream_error" || result.reason === "not_configured" || result.reason === "write_failed"
        ? 502
        : 400;
  return NextResponse.json(result, { status });
}
