import { NextResponse } from "next/server";
import { lookupOrderTracking } from "@/features/orders/track";
import { allowAttempt } from "@/lib/track-order";

// POST /api/track-order  { order_no, phone }
//
// No login: the order number AND the delivery phone number must both match
// (features/orders/track.ts). Every miss gets the same 404, so the answer
// never says which of the two was wrong. Attempts are capped per IP.
export async function POST(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  if (!allowAttempt(`track:${ip}`)) {
    return NextResponse.json(
      { ok: false, reason: "too_many_attempts" },
      { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "600" } }
    );
  }

  const body = await req.json().catch(() => ({}));
  const order = await lookupOrderTracking(String(body?.order_no ?? ""), String(body?.phone ?? ""));
  if (!order) {
    return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json({ ok: true, order }, { headers: { "Cache-Control": "no-store" } });
}
