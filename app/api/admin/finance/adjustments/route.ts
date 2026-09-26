import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { adjustSeller } from "@/features/finance/server";

// POST /api/admin/finance/adjustments  { seller_id, amount, reason, reference? }
// A credit (amount > 0) or a debit (amount < 0) to a seller's balance: a
// damaged-item claim, a recovery after a return on an already-paid order, a
// goodwill credit. Posted to the ledger with the reason, which the seller sees.
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: auth.reason }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const sellerId = String(body.seller_id ?? "");
  const amount = Math.round(Number(body.amount) * 100) / 100;
  const reason = String(body.reason ?? "").trim();
  const reference = String(body.reference ?? "").trim();
  const errors: Record<string, string> = {};
  if (!/^[0-9a-f-]{36}$/i.test(sellerId)) errors.seller_id = "Pick a seller";
  if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 1_000_000) errors.amount = "A non-zero amount up to ₹10,00,000";
  if (reason.length < 5) errors.reason = "Say why — the seller sees this";
  if (Object.keys(errors).length) return NextResponse.json({ ok: false, errors }, { status: 400 });
  const txn = await adjustSeller({ sellerId, amount, reason, reference, adminId: auth.userId });
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "ledger_adjustment",
    entity_id: txn,
    action: "adjustment_create",
    payload: { seller_id: sellerId, amount, reason, reference }
  });
  return NextResponse.json({ ok: true, id: txn });
}
