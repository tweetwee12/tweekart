import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

// POST /api/admin/agent-withdrawals/[id]/decide  { action: "approve" | "reject" | "mark_paid", reason?, utr? }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const action = body?.action;
  const reason = String(body?.reason ?? "").trim();
  const utr = String(body?.utr ?? "").trim();

  if (action !== "approve" && action !== "reject" && action !== "mark_paid") {
    return NextResponse.json({ ok: false, reason: "bad_action" }, { status: 400 });
  }
  if (action === "reject" && !reason) {
    return NextResponse.json({ ok: false, reason: "reason_required" }, { status: 400 });
  }
  if (action === "mark_paid" && !utr) {
    return NextResponse.json({ ok: false, reason: "utr_required" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const { data: w } = await sb
    .from("agent_withdrawals")
    .select("id, agent_id, amount, status")
    .eq("id", id)
    .maybeSingle();
  if (!w) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });

  const now = new Date().toISOString();
  if (action === "approve") {
    await sb
      .from("agent_withdrawals")
      .update({ status: "approved", reviewed_by: auth.userId, reviewed_at: now })
      .eq("id", id);
  } else if (action === "reject") {
    await sb
      .from("agent_withdrawals")
      .update({ status: "rejected", reviewed_by: auth.userId, reviewed_at: now, reviewer_note: reason })
      .eq("id", id);
    // Reverse the pending debit on the ledger.
    await sb
      .from("agent_ledger")
      .update({ status: "rejected", note: `Withdrawal rejected: ${reason}` })
      .eq("related_withdrawal_id", id);
  } else {
    await sb.from("agent_withdrawals").update({ status: "paid", utr, paid_at: now }).eq("id", id);
    // Confirm the previously pending debit so the balance reflects the payout.
    await sb
      .from("agent_ledger")
      .update({ status: "confirmed", confirmed_at: now })
      .eq("related_withdrawal_id", id);
  }

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "agent_withdrawal",
    entity_id: id,
    action: action === "approve" ? "approve" : action === "reject" ? "reject" : "mark_paid",
    payload: { agent_id: w.agent_id, amount: w.amount, reason: reason || undefined, utr: utr || undefined }
  });
  return NextResponse.json({ ok: true });
}
