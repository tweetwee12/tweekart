import { after, NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { campaignAudience, createCampaign, processDueCampaigns, validatePlan } from "@/features/notifications/campaigns";

export const maxDuration = 300;

// POST /api/admin/push/campaign
//   { route, variants: [{title, body, image_url}, {…B}?], ab_mode: "split" | "winner",
//     test_percent, winner_after_hours, send_at?: ISO, audience: "test" | "all" }
// Creates a push_campaigns row (migration 082). "test" goes to the admin's
// own devices right away, every variant. "all" goes to every app user who
// allows offers — now (sent after the response, since a large audience takes
// a while) or at send_at, when the pg_cron scheduler picks it up.
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: auth.reason }, { status: 403 });

  const input = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validatePlan(input);
  if (!v.ok) return NextResponse.json({ ok: false, errors: v.errors }, { status: 400 });
  const plan = v.value;

  const campaign = await createCampaign(plan, auth.userId);
  const now = plan.sendAt.getTime() <= Date.now() + 60_000;
  const targeted = plan.audience === "test" ? 1 : (await campaignAudience()).length;

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "push_campaign",
    entity_id: campaign.id,
    action: now ? "push_send" : "push_schedule",
    payload: {
      audience: plan.audience,
      targeted,
      send_at: campaign.send_at,
      ab_mode: plan.abMode,
      test_percent: plan.testPercent,
      winner_after_hours: plan.winnerAfterHours,
      variants: plan.variants
    }
  });
  if (now) after(() => processDueCampaigns().then(() => undefined));

  return NextResponse.json({ ok: true, id: campaign.id, scheduled: !now, send_at: campaign.send_at, audience: plan.audience, targeted });
}
