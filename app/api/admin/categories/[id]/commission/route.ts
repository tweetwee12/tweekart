import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

// POST /api/admin/categories/[id]/commission  { pct: number }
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
  const { data: before } = await sb.from("categories").select("name, commission_pct").eq("id", id).maybeSingle();
  if (!before) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });

  const { error } = await sb.from("categories").update({ commission_pct: pct }).eq("id", id);
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "category",
    entity_id: id,
    action: "commission_set",
    payload: { category: before.name, from: before.commission_pct, to: pct }
  });
  return NextResponse.json({ ok: true });
}
