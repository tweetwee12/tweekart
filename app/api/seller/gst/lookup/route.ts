import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { lookupGstin } from "@/features/seller/gst";

// GET /api/seller/gst/lookup?gstin=22AAAAA0000A1Z5
//
// The public Search Taxpayer lookup, shown in the modal before the seller is
// sent to gst.gov.in to switch on API access. It is a convenience, never a
// credential: it answers for any GSTIN, so `ok: true` here means "this
// registration exists", not "it is yours". Only the OTP handshake settles that.
//
// Authenticated so it cannot be used as a free public GSTIN-lookup endpoint on
// our GSP quota. A missing/unconfigured provider returns `identity: null` and
// the modal simply skips the preview.
export async function GET(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });

  const gstin = (new URL(req.url).searchParams.get("gstin") ?? "").trim().toUpperCase();
  if (gstin.length === 0) return NextResponse.json({ ok: false, reason: "invalid_gstin" }, { status: 400 });

  const identity = await lookupGstin(gstin);
  return NextResponse.json({ ok: true, identity });
}
