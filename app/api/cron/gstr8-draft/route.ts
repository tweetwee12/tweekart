import { NextResponse } from "next/server";
import { prepareMonthlyDraft, recordAutoRun } from "@/features/admin/server/gstr8Auto";

// GET/POST /api/cron/gstr8-draft
// Fills the previous month's GSTR-8 Table 3 from orders so the return is ready
// to review rather than to key in. Runs on the 1st; the return is due the 10th.
// Scheduled in vercel.json; guarded with CRON_SECRET, which Vercel Cron sends
// as a bearer token.
//
// It never overwrites a draft somebody has already worked on, and it never
// files anything — see features/admin/server/gstr8Auto.ts.

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, reason: "not_configured" }, { status: 500 });
  if ((req.headers.get("authorization") ?? "") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, reason: "unauthorized" }, { status: 401 });
  }

  const result = await prepareMonthlyDraft();
  await recordAutoRun(result);

  // 200 even when nothing was filled: "no orders that month" and "somebody is
  // already working on it" are both correct outcomes, and a red cron run that
  // means neither teaches people to ignore red cron runs.
  return NextResponse.json({ ok: result.status !== "failed", ...result });
}

// Vercel Cron only issues GETs.
export const GET = POST;
