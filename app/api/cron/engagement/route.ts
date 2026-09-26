import { NextResponse } from "next/server";
import { runEngagement } from "@/features/notifications/engagement";

// GET/POST /api/cron/engagement
// The daily reminder run — wishlist price drops and restocks, cart nudges and
// review requests (features/notifications/engagement.ts). Scheduled in
// vercel.json for 10:00 IST; guarded with CRON_SECRET, which Vercel Cron
// sends as a bearer token.

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, reason: "not_configured" }, { status: 500 });
  if ((req.headers.get("authorization") ?? "") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, reason: "unauthorized" }, { status: 401 });
  }
  const result = await runEngagement();
  return NextResponse.json({ ok: true, ...result });
}

// Vercel Cron only issues GETs.
export const GET = POST;
