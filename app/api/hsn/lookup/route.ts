import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { lookupHsnDescription } from "@/lib/hsn-lookup";
import { typicalGstRateForHsn } from "@/lib/gst-rate-reference";

// Any authenticated user (seller, admin, agent all use this from the shared
// product form) — the lookup is a read-only GST reference, not scoped data.
export async function GET(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });

  const code = (new URL(req.url).searchParams.get("code") ?? "").trim();
  if (!/^\d{4,8}$/.test(code)) return NextResponse.json({ ok: false, reason: "invalid_code" }, { status: 400 });

  // typical_gst_rate_pct comes from our own DB (no live API needed) so it's
  // present even when the live description lookup is unconfigured/unavailable.
  const [result, typical_gst_rate_pct] = await Promise.all([lookupHsnDescription(code), typicalGstRateForHsn(code)]);
  return NextResponse.json({ ...result, typical_gst_rate_pct });
}
