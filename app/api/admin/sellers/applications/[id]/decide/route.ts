import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

// POST /api/admin/sellers/applications/[id]/decide  { decision: "approve" | "reject", reason? }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const decision = body?.decision;
  const reason = String(body?.reason ?? "").trim();

  if (decision !== "approve" && decision !== "reject") {
    return NextResponse.json({ ok: false, reason: "bad_decision" }, { status: 400 });
  }
  if (decision === "reject" && !reason) {
    return NextResponse.json({ ok: false, reason: "reason_required" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const { data: app } = await sb.from("seller_applications").select("*").eq("id", id).maybeSingle();
  if (!app) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });

  if (decision === "approve") {
    await sb
      .from("seller_applications")
      .update({ status: "approved", reviewed_by: auth.userId, reviewed_at: new Date().toISOString() })
      .eq("id", id);
    // Flip user profile role + create sellers row.
    await sb
      .from("user_profiles")
      .upsert({ user_id: app.user_id, role: "seller", status: "active" }, { onConflict: "user_id" });
    await sb
      .from("sellers")
      .upsert({ user_id: app.user_id, business_name: app.business_name }, { onConflict: "user_id" });
  } else {
    await sb
      .from("seller_applications")
      .update({
        status: "rejected",
        rejection_reason: reason,
        reviewed_by: auth.userId,
        reviewed_at: new Date().toISOString()
      })
      .eq("id", id);
  }

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "seller_application",
    entity_id: id,
    action: decision === "approve" ? "approve" : "reject",
    payload: { user_id: app.user_id, reason: decision === "reject" ? reason : undefined }
  });
  return NextResponse.json({ ok: true });
}
