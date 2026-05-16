import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

// POST /api/admin/payouts/[id]/decide  { action: "process" | "mark_paid", utr?: string }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const action = body?.action;
  const utr = String(body?.utr ?? "").trim();

  if (action !== "process" && action !== "mark_paid") {
    return NextResponse.json({ ok: false, reason: "bad_action" }, { status: 400 });
  }
  if (action === "mark_paid" && !utr) {
    return NextResponse.json({ ok: false, reason: "utr_required" }, { status: 400 });
  }

  const sb = await supabaseServer();

  // PRD §14.4 — refuse to release a payout if its net exceeds the amount
  // actually payable for the seller's period right now (delivered orders past
  // the return window with no open return). Stops admin from accidentally
  // paying out items still in fulfillment or eligible for refund.
  const { data: payout } = await sb
    .from("payouts")
    .select("seller_id, period_start, period_end, net, status")
    .eq("id", id)
    .maybeSingle();
  if (!payout) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  if (payout.status === "paid") {
    return NextResponse.json({ ok: false, reason: "already_paid" }, { status: 409 });
  }

  const { data: payable, error: payableErr } = await sb.rpc("seller_payable_amount", {
    p_seller_id: payout.seller_id,
    p_period_start: payout.period_start,
    p_period_end: payout.period_end
  });
  if (payableErr) return NextResponse.json({ ok: false, reason: payableErr.message }, { status: 500 });
  const payableAmount = Number(payable ?? 0);
  if (payout.net > payableAmount) {
    return NextResponse.json(
      {
        ok: false,
        reason: "not_yet_eligible",
        payable: payableAmount,
        requested: payout.net
      },
      { status: 409 }
    );
  }

  const update: Record<string, unknown> =
    action === "process"
      ? { status: "processing" }
      : { status: "paid", utr, paid_at: new Date().toISOString() };
  const { error } = await sb.from("payouts").update(update).eq("id", id);
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "payout",
    entity_id: id,
    action: action === "process" ? "process" : "mark_paid",
    payload: action === "mark_paid" ? { utr } : {}
  });
  return NextResponse.json({ ok: true });
}
