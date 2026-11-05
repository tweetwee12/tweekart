import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { checkGstinRegister } from "@/features/seller/gstin-register";

// GET /api/seller/gst/register?gstin=19ABCDE1234F1Z5
//
// What the public GST register says about a GSTIN: legal name, status, state.
// The seller apply form calls it as soon as a full GSTIN is typed, so a
// cancelled or non-existent one is caught there rather than on submit.
//
// A lookup, not a proof — `ok: true` means "this registration exists", not "it
// is yours" (see lib/gst/register.ts). Signed-in only, cached, and capped per
// account per day, because every fresh answer costs a paid credit.
export async function GET(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });

  const gstin = new URL(req.url).searchParams.get("gstin") ?? "";
  const result = await checkGstinRegister(gstin, { userId });
  if (result.ok) return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });

  const status = result.reason === "invalid_gstin" ? 400 : result.reason === "limit_reached" ? 429 : 503;
  return NextResponse.json(result, { status, headers: { "Cache-Control": "no-store" } });
}
