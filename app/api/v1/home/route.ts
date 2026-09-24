import { NextResponse } from "next/server";
import { buildScreen } from "@/features/sdui/screens";

// GET /api/v1/home — the admin-built home page as an SDUI screen. Same as
// /api/v1/sdui?route=/ ; named separately because it is the app's front door.
export async function GET() {
  const screen = await buildScreen("/");
  return NextResponse.json(screen, { headers: { "Cache-Control": "s-maxage=60, stale-while-revalidate=300" } });
}
