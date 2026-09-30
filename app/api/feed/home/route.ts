import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { buildHomeFeed } from "@/features/recommendations/server";

// POST /api/feed/home  { activity?, pincode?, seed?, off? }
//
// This shopper's order for the homepage product grid (migration 092). The
// body's `activity` is the browser's own recent views, cart adds and
// searches; it is used for this one response and never stored or logged.
// Signed-in customers' purchases, cart, wishlist and views are added from our
// tables unless they switched personalisation off. Never cached.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    activity?: unknown;
    pincode?: unknown;
    seed?: unknown;
    off?: unknown;
  };
  const userId = await getAuthUserIdFromRequest(req);
  try {
    const feed = await buildHomeFeed({
      userId,
      device: body.activity,
      pincode: typeof body.pincode === "string" ? body.pincode.trim() : null,
      seed: typeof body.seed === "string" ? body.seed : "",
      deviceOff: body.off === true
    });
    return NextResponse.json({ ok: true, ...feed }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("home_feed_failed", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ ok: false, reason: "failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
