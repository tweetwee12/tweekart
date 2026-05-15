import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

// POST /api/admin/reviews/[id]/decide  { decision: "approve" | "reject" }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const decision = body?.decision;

  if (decision !== "approve" && decision !== "reject") {
    return NextResponse.json({ ok: false, reason: "invalid_decision" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const { error } = await sb
    .from("reviews")
    .update({ status: decision === "approve" ? "approved" : "rejected" })
    .eq("id", id);
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "review",
    entity_id: id,
    action: decision === "approve" ? "approve" : "reject",
    payload: {}
  });

  return NextResponse.json({ ok: true });
}
