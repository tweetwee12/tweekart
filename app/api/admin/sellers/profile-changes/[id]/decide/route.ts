import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

// POST /api/admin/sellers/profile-changes/[id]/decide  { decision: "approve" | "reject", reason? }
//
// Approving is the ONLY path by which a seller's business name, phone, GSTIN or
// PAN changes — the seller's own submit just queues the request (migration 061).
// On approval the values are copied onto `sellers`, which is what invoices,
// shipping labels and the master sheet read.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: auth.reason }, { status: 403 });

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
  const { data: request } = await sb
    .from("seller_profile_change_requests")
    .select("id, user_id, business_name, contact_phone, gst_number, pan_number, status")
    .eq("id", id)
    .maybeSingle();
  if (!request) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  // Two admins with the queue open shouldn't be able to decide the same row
  // twice — the second one would re-apply stale values over a later change.
  if (request.status !== "pending") {
    return NextResponse.json({ ok: false, reason: "already_decided" }, { status: 409 });
  }

  const reviewed = { reviewed_by: auth.userId, reviewed_at: new Date().toISOString() };

  if (decision === "approve") {
    // Apply first: if the seller update fails, the request stays pending and can
    // be retried, rather than being marked approved with nothing applied.
    const { error: applyErr } = await sb
      .from("sellers")
      .update({
        business_name: request.business_name,
        contact_phone: request.contact_phone,
        gst_number: request.gst_number,
        pan_number: request.pan_number
      })
      .eq("user_id", request.user_id);
    if (applyErr) return NextResponse.json({ ok: false, reason: applyErr.message }, { status: 500 });

    await sb.from("seller_profile_change_requests").update({ status: "approved", ...reviewed }).eq("id", id);
  } else {
    await sb
      .from("seller_profile_change_requests")
      .update({ status: "rejected", rejection_reason: reason, ...reviewed })
      .eq("id", id);
  }

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "seller_profile_change",
    entity_id: id,
    action: decision === "approve" ? "approve" : "reject",
    payload: {
      user_id: request.user_id,
      business_name: request.business_name,
      contact_phone: request.contact_phone,
      gst_number: request.gst_number,
      pan_number: request.pan_number,
      reason: decision === "reject" ? reason : undefined
    }
  });

  return NextResponse.json({ ok: true });
}
