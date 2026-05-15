import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

// POST /api/admin/b2b/[id]/decide  { decision: "verify" | "reject", reason?: string }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const decision = body?.decision;
  const reason = String(body?.reason ?? "").trim();

  if (decision !== "verify" && decision !== "reject") {
    return NextResponse.json({ ok: false, reason: "invalid_decision" }, { status: 400 });
  }
  if (decision === "reject" && !reason) {
    return NextResponse.json({ ok: false, reason: "reason_required" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const update = decision === "verify"
    ? { b2b_verified: true }
    : { role: "customer", b2b_verified: false };

  const { error } = await sb
    .from("user_profiles")
    .update(update)
    .eq("user_id", id)
    .eq("role", "b2b_buyer");
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "b2b_application",
    entity_id: id,
    action: decision === "verify" ? "approve" : "reject",
    payload: decision === "reject" ? { reason } : {}
  });

  return NextResponse.json({ ok: true });
}
