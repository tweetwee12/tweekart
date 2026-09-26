import { after, NextResponse } from "next/server";
import { processDueCampaigns } from "@/features/notifications/campaigns";

// GET/POST /api/cron/push-campaigns
// Sends scheduled App push campaigns and A/B winner sends that are due
// (features/notifications/campaigns.ts). Called every minute — only when
// something is due — by the pg_cron job in migration 082, with
// PUSH_SCHEDULER_SECRET as a bearer token (kept in Supabase Vault as
// push_scheduler_secret). CRON_SECRET is accepted too, for a manual run.
//
// Answers at once and sends after the response: pg_net gives up after 10 s,
// and a large audience takes longer than that.

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: Request) {
  const secrets = [process.env.PUSH_SCHEDULER_SECRET, process.env.CRON_SECRET].filter((s): s is string => !!s);
  if (secrets.length === 0) return NextResponse.json({ ok: false, reason: "not_configured" }, { status: 500 });
  const auth = req.headers.get("authorization") ?? "";
  if (!secrets.some(s => auth === `Bearer ${s}`)) {
    return NextResponse.json({ ok: false, reason: "unauthorized" }, { status: 401 });
  }
  after(async () => {
    const result = await processDueCampaigns();
    if (result.processed.length) console.log("push campaigns processed", JSON.stringify(result.processed));
  });
  return NextResponse.json({ ok: true, accepted: true }, { status: 202 });
}

export const GET = POST;
