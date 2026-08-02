import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { upsertGstRateReference } from "@/features/admin/server/gstRates";

// POST /api/admin/gst-rates — create or update one chapter's reference rate.
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const input = {
    hsn_chapter: String(body?.hsn_chapter ?? ""),
    label: String(body?.label ?? ""),
    rate_pct: Number(body?.rate_pct)
  };
  const result = await upsertGstRateReference(auth.userId, input);
  if (!result.ok) return NextResponse.json(result, { status: 400 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "gst_rate_reference",
    entity_id: null,
    action: "gst_rate_upsert",
    payload: input
  });

  return NextResponse.json({ ok: true });
}
