import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { startGstVerification } from "@/features/seller/gst";
import { clientIp } from "@/lib/client-ip";

// POST /api/seller/gst/otp  { gstin, username }
// Step one of GSTN taxpayer authentication: asks the GST portal to send an OTP
// to the mobile and email registered against this GSTIN.
//
// Guarded by plain authentication, not requireSeller(): the people who need
// this most are applicants who are not sellers yet. It only ever acts on the
// caller's own user id, and the GSTIN it claims is checked against the
// one-per-account / one-per-GSTIN rules in the feature module.
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const result = await startGstVerification(userId, {
    gstin: String(body?.gstin ?? ""),
    username: String(body?.username ?? ""),
    ip: clientIp(req)
  });

  if (result.ok) return NextResponse.json(result);

  // 409 for "this GSTIN is spoken for", 400 for anything the seller can retype,
  // 502 when GSTN itself is the problem — so the client can tell a dead end
  // from a typo without parsing copy.
  const status =
    result.reason === "already_verified" || result.reason === "gstin_taken"
      ? 409
      : result.reason === "upstream_error" || result.reason === "not_configured" || result.reason === "write_failed"
        ? 502
        : 400;
  return NextResponse.json(result, { status });
}
