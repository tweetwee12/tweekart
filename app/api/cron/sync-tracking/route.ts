import { NextResponse } from "next/server";
import { syncOpenShipments } from "@/features/shipping/tracking";

// GET/POST /api/cron/sync-tracking
// Asks Ekart for the status of every booked parcel not yet delivered —
// the safety net behind the tracking webhook (/api/courier/ekart).
// Scheduled in vercel.json; guarded with CRON_SECRET, which Vercel Cron sends
// as a bearer token.

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, reason: "not_configured" }, { status: 500 });
  if ((req.headers.get("authorization") ?? "") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, reason: "unauthorized" }, { status: 401 });
  }
  const result = await syncOpenShipments();
  return NextResponse.json({ ok: true, ...result });
}

// Vercel Cron only issues GETs.
export const GET = POST;
