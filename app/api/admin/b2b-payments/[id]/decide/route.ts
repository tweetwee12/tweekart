import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

// POST /api/admin/b2b-payments/[id]/decide  { decision: "verify" | "reject", reason?: string }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const decision = body?.decision;
  const reason = String(body?.reason ?? "").trim();

  if (decision !== "verify" && decision !== "reject") {
    return NextResponse.json({ ok: false, reason: "bad_decision" }, { status: 400 });
  }
  if (decision === "reject" && !reason) {
    return NextResponse.json({ ok: false, reason: "reason_required" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const { data: receipt } = await sb
    .from("b2b_payment_receipts")
    .select("id, order_id, status")
    .eq("id", id)
    .maybeSingle();
  if (!receipt) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  if (receipt.status !== "verification_pending") {
    return NextResponse.json({ ok: false, reason: "already_decided" }, { status: 409 });
  }

  const now = new Date().toISOString();
  if (decision === "verify") {
    await sb
      .from("b2b_payment_receipts")
      .update({ status: "verified", reviewer_note: reason || null, reviewed_at: now })
      .eq("id", id);
    await sb
      .from("b2b_orders")
      .update({ status: "payment_verified", verified_at: now })
      .eq("id", receipt.order_id);
    // PRD §14.5 — payment verification creates the referring agent's
    // *pending* earn entry. It flips to confirmed only on delivery.
    await sb.rpc("credit_agent_referral_pending", { p_b2b_order_id: receipt.order_id });
  } else {
    await sb
      .from("b2b_payment_receipts")
      .update({ status: "rejected", reviewer_note: reason, reviewed_at: now })
      .eq("id", id);
    await sb.from("b2b_orders").update({ status: "rejected" }).eq("id", receipt.order_id);
    // If a previous verify already credited the agent (rare but possible if
    // the receipt was re-verified then rejected), reverse it.
    await sb.rpc("reverse_agent_referral", {
      p_b2b_order_id: receipt.order_id,
      p_note: `Payment receipt rejected: ${reason}`
    });
    // Restore stock that was reserved at order creation.
    await sb.rpc("restore_b2b_order_stock", { p_b2b_order_id: receipt.order_id });
  }

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "b2b_payment",
    entity_id: id,
    action: decision === "verify" ? "verify_payment" : "reject",
    payload: { order_id: receipt.order_id, reason: reason || undefined }
  });
  return NextResponse.json({ ok: true });
}
