import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { generatePayouts } from "@/features/finance/server";

// POST /api/admin/finance/payouts/generate
// Posts every parcel that has cleared its return window, then creates one
// payout per seller whose available balance reaches the minimum and who has a
// bank account on file (finance_generate_payouts, migration 083).
export async function POST() {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: auth.reason }, { status: 403 });
  const created = await generatePayouts(auth.userId);
  await writeAuditLog({ actor_user_id: auth.userId, entity_type: "payout", entity_id: null, action: "payout_generate", payload: { created } });
  return NextResponse.json({ ok: true, created });
}
