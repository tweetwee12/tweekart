import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

// POST /api/admin/sellers/[id]/suspend  { suspended: boolean, reason: string }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const suspended = !!body?.suspended;
  const reason = String(body?.reason ?? "").trim();
  if (suspended && !reason) return NextResponse.json({ ok: false, reason: "reason_required" }, { status: 400 });

  const sb = await supabaseServer();
  const { error } = await sb
    .from("user_profiles")
    .update({ status: suspended ? "suspended" : "active" })
    .eq("user_id", id);
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "seller",
    entity_id: id,
    action: suspended ? "suspend" : "unsuspend",
    payload: { reason }
  });
  return NextResponse.json({ ok: true });
}
