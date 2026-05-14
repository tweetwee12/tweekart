import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const reason = String(body?.reason ?? "").trim();
  if (!reason) return NextResponse.json({ ok: false, reason: "reason_required" }, { status: 400 });

  const sb = await supabaseServer();
  const { error } = await sb
    .from("products")
    .update({
      approval_status: "rejected",
      visible: false,
      rejection_reason: reason,
      rejected_at: new Date().toISOString()
    })
    .eq("id", id);
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "product",
    entity_id: id,
    action: "reject",
    payload: { reason }
  });
  return NextResponse.json({ ok: true });
}
