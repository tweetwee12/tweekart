import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { markPayoutPaid } from "@/features/finance/server";

// POST /api/admin/payouts/[id]/decide  { action: "process" | "mark_paid", utr?: string }
//
// A payout can only take what is in the seller's ledger balance (migration
// 083): money reaches the balance only after the parcel is delivered, the
// return window has passed and no return is open. "mark_paid" records the UTR
// and debits the balance in one step (finance_mark_payout_paid), keyed on the
// payout id so a double click can never pay twice.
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
  if (action === "mark_paid" && !/^[A-Za-z0-9-]{6,40}$/.test(utr)) {
    return NextResponse.json({ ok: false, reason: "utr_required" }, { status: 400 });
  }

  const sb = supabaseAdmin();
  const { data: payout } = await sb.from("payouts").select("seller_id, net, status").eq("id", id).maybeSingle();
  if (!payout) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  if (payout.status === "paid") return NextResponse.json({ ok: false, reason: "already_paid" }, { status: 409 });

  if (action === "process") {
    const { data: balance } = await sb.rpc("seller_ledger_balance", { p_seller_id: payout.seller_id });
    if (Number(payout.net) > Number(balance ?? 0)) {
      return NextResponse.json({ ok: false, reason: "not_yet_eligible", payable: Number(balance ?? 0), requested: payout.net }, { status: 409 });
    }
    const { error } = await sb.from("payouts").update({ status: "processing" }).eq("id", id).in("status", ["pending", "payable"]);
    if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });
  } else {
    const result = await markPayoutPaid(id, utr, auth.userId);
    if (result !== "ok") {
      const status = result === "not_found" ? 404 : 409;
      return NextResponse.json({ ok: false, reason: result === "insufficient_balance" ? "not_yet_eligible" : result }, { status });
    }
  }

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "payout",
    entity_id: id,
    action: action === "process" ? "process" : "mark_paid",
    payload: action === "mark_paid" ? { utr, net: payout.net } : {}
  });
  return NextResponse.json({ ok: true });
}
