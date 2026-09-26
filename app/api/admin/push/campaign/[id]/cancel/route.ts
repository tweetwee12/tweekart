import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { cancelCampaign } from "@/features/notifications/campaigns";

// POST /api/admin/push/campaign/:id/cancel
// Stops a scheduled campaign before it goes out, or an A/B test's winner
// send. Anything already delivered stays delivered.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: auth.reason }, { status: 403 });

  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: false, reason: "invalid" }, { status: 400 });
  const row = await cancelCampaign(id);
  if (!row) return NextResponse.json({ ok: false, reason: "not_cancellable" }, { status: 409 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "push_campaign",
    entity_id: id,
    action: "push_cancel",
    payload: { phase: row.phase, send_at: row.send_at, winner_send_at: row.winner_send_at, sent_count: row.sent_count }
  });
  return NextResponse.json({ ok: true });
}
