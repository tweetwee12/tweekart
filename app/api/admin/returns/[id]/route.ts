import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { notifyRefund, notifyReturnDecision } from "@/features/notifications/order-push";

// POST /api/admin/returns/[id]
//   { action: "approve",  refund_amount: number, note?: string }
//   { action: "reject",   note: string }
//   { action: "receive",  note?: string }
//   { action: "refund",   note?: string }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const action = body?.action;
  const note = body?.note ? String(body.note).trim() : null;

  const sb = await supabaseServer();
  const { data: ret, error: readErr } = await sb
    .from("returns")
    .select("id, order_id, status, refund_amount")
    .eq("id", id)
    .maybeSingle();
  if (readErr || !ret) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {};
  const auditAction: "approve" | "reject" | "return_received" | "refund_initiated" =
    action === "approve" ? "approve" :
    action === "reject"  ? "reject" :
    action === "receive" ? "return_received" :
    action === "refund"  ? "refund_initiated" :
    (() => { throw new Error("invalid_action"); })();

  if (action === "approve") {
    if (ret.status !== "requested") {
      return NextResponse.json({ ok: false, reason: "wrong_state" }, { status: 400 });
    }
    const amount = Math.round(Number(body?.refund_amount));
    if (!Number.isFinite(amount) || amount < 0) {
      return NextResponse.json({ ok: false, reason: "invalid_refund_amount" }, { status: 400 });
    }
    patch.status = "approved";
    patch.refund_amount = amount;
    patch.decided_at = now;
    if (note) patch.reviewer_note = note;
  } else if (action === "reject") {
    if (ret.status !== "requested") {
      return NextResponse.json({ ok: false, reason: "wrong_state" }, { status: 400 });
    }
    if (!note) return NextResponse.json({ ok: false, reason: "reason_required" }, { status: 400 });
    patch.status = "rejected";
    patch.decided_at = now;
    patch.reviewer_note = note;
  } else if (action === "receive") {
    if (ret.status !== "approved") {
      return NextResponse.json({ ok: false, reason: "wrong_state" }, { status: 400 });
    }
    patch.status = "received";
    patch.received_at = now;
    if (note) patch.reviewer_note = note;
  } else if (action === "refund") {
    if (ret.status !== "received") {
      return NextResponse.json({ ok: false, reason: "wrong_state" }, { status: 400 });
    }
    patch.status = "refunded";
    patch.refunded_at = now;
    if (note) patch.reviewer_note = note;
  } else {
    return NextResponse.json({ ok: false, reason: "invalid_action" }, { status: 400 });
  }

  const { error: updErr } = await sb.from("returns").update(patch).eq("id", id);
  if (updErr) return NextResponse.json({ ok: false, reason: updErr.message }, { status: 500 });

  // Mark the order itself refunded so the buyer can see it.
  if (action === "refund") {
    await sb.from("orders").update({ payment_status: "refunded" }).eq("id", ret.order_id);
    notifyRefund(ret.order_id, ret.refund_amount ?? null);
  } else {
    notifyReturnDecision(ret.order_id, patch.status as "approved" | "rejected" | "received");
  }

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: action === "refund" ? "refund" : "return",
    entity_id: id,
    action: auditAction,
    payload: { order_id: ret.order_id, ...(note ? { note } : {}), ...(action === "approve" ? { refund_amount: patch.refund_amount } : {}) }
  });

  return NextResponse.json({ ok: true });
}
