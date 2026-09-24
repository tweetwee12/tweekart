import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/features/app-config";
import { SDUI_SCHEMA } from "@/features/sdui/schema";

// GET /api/v1/app/config — read by the Flutter app on every launch: whether
// this build must or may update, feature flags, and the SDUI schema served.
export async function GET() {
  return NextResponse.json(
    { ...APP_CONFIG, sdui_schema: SDUI_SCHEMA },
    { headers: { "Cache-Control": "s-maxage=300, stale-while-revalidate=600" } }
  );
}
