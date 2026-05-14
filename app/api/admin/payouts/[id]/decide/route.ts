import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

// POST /api/admin/payouts/[id]/decide  { action: "process" | "mark_paid", utr?: string }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const action = body?.action;
  const utr = String(body?.utr ?? "").trim();

  if (action !== "process" && action !== "mark_paid") {
    return NextResponse.json({ ok: false, reason: "bad_action" }, { status: 400 });
  }
  if (action === "mark_paid" && !utr) {
    return NextResponse.json({ ok: false, reason: "utr_required" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const update: Record<string, unknown> =
    action === "process"
      ? { status: "processing" }
      : { status: "paid", utr, paid_at: new Date().toISOString() };
  const { error } = await sb.from("payouts").update(update).eq("id", id);
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "payout",
    entity_id: id,
    action: action === "process" ? "process" : "mark_paid",
    payload: action === "mark_paid" ? { utr } : {}
  });
  return NextResponse.json({ ok: true });
}
