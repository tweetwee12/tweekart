import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { redeemSellerReferralCode } from "@/features/agent/server";
import { generateNextSellerCode } from "@/features/admin/server/sellers";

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
    // Keep an existing seller_code on re-approval (e.g. after a suspension)
    // rather than minting a second one for the same seller.
    const { data: existingSeller } = await sb
      .from("sellers")
      .select("seller_code")
      .eq("user_id", app.user_id)
      .maybeSingle();
    const seller_code = existingSeller?.seller_code ?? (await generateNextSellerCode());
    await sb
      .from("sellers")
      .upsert({ user_id: app.user_id, business_name: app.business_name, seller_code }, { onConflict: "user_id" });
    // Attribute the new seller to the agent whose code was used at apply time.
    // Failures (bad code, self-referral, already-attributed) are swallowed —
    // they shouldn't block the seller approval; the admin will see the audit.
    if (app.referral_code) {
      const redeem = await redeemSellerReferralCode(app.user_id, app.referral_code);
      if (!redeem.ok) {
        // Don't block approval — surface in server logs for follow-up.
        console.error("seller_referral_redeem_failed", {
          application_id: id,
          user_id: app.user_id,
          referral_code: app.referral_code,
          reason: redeem.reason
        });
      }
    }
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
