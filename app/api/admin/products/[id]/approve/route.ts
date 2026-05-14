import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const sb = await supabaseServer();
  const { error } = await sb
    .from("products")
    .update({ approval_status: "approved", visible: true, rejection_reason: null, rejected_at: null })
    .eq("id", id);
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "product",
    entity_id: id,
    action: "approve"
  });
  return NextResponse.json({ ok: true });
}
