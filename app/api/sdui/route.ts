import { NextResponse } from "next/server";
import { buildScreen } from "@/features/sdui/screens";

// GET /api/sdui?route=/category/phones
// The Flutter app's screen for a website path (features/sdui/schema.ts).
// Public and user-agnostic — nothing per-user is baked into a screen (cart,
// wishlist and auth state live in the app) — so it is CDN-cacheable.
export async function GET(req: Request) {
  const route = new URL(req.url).searchParams.get("route") || "/";
  if (!route.startsWith("/") || route.length > 2048) {
    return NextResponse.json({ ok: false, reason: "bad_route" }, { status: 400 });
  }
  const screen = await buildScreen(route);
  if (!screen) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  const maxAge = screen.max_age_s ?? 0;
  return NextResponse.json(screen, {
    headers: { "Cache-Control": maxAge > 0 ? `s-maxage=${maxAge}, stale-while-revalidate=300` : "no-store" }
  });
}
