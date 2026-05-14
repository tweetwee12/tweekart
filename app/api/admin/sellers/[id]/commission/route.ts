import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

// POST /api/admin/sellers/[id]/commission  { pct: number }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const pct = Number(body?.pct);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
    return NextResponse.json({ ok: false, reason: "bad_pct" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const { data: before } = await sb.from("sellers").select("commission_pct").eq("user_id", id).maybeSingle();
  const { error } = await sb.from("sellers").update({ commission_pct: pct }).eq("user_id", id);
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "seller",
    entity_id: id,
    action: "commission_set",
    payload: { from: before?.commission_pct ?? null, to: pct }
  });
  return NextResponse.json({ ok: true });
}
