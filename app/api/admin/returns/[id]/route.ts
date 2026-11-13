import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { notifyRefund, notifyReturnDecision } from "@/features/notifications/order-push";
import { refundPayment } from "@/lib/razorpay";
import { markOrderRefundedIfFull, recordRefund } from "@/features/refunds/server";
import { returnRefundLimit } from "@/features/refunds/limit";
import { supabaseAdmin } from "@/lib/supabase/admin";

// POST /api/admin/returns/[id]
//   { action: "approve",  refund_amount: number, note?: string }
//     refund_amount may not exceed the returned goods after the coupon, nor
//     what is left of the order after other refunds (features/refunds/limit.ts):
//     it becomes the seller's credit note, which cannot exceed the invoice.
//   { action: "reject",   note: string }
//   { action: "receive",  note?: string, return_shipping?: [{ seller_id, amount }] }
//     return_shipping: what the return courier cost, per seller the goods go
//     back to (whole rupees, 1–10000; 0 or absent = none). The seller pays it
//     on every return (policy); migration 114 takes it off their settlement,
//     or their balance when the settlement has already posted.
//   { action: "refund",   note?: string, reference?: string }
//
// "refund" moves the money (094): a prepaid order is refunded through Razorpay
// for the approved amount; a cash-on-delivery order is paid by the admin to the
// customer's UPI/bank first, and `reference` (the UTR) is required as proof.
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
    .select("id, order_id, user_id, status, refund_amount, refund_upi, item_ids")
    .eq("id", id)
    .maybeSingle();
  if (readErr || !ret) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {};
  const returnShipping: Array<{ seller_id: string; amount: number }> = [];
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
    const limit = await returnRefundLimit(ret as { id: string; order_id: string; item_ids: string[] | null });
    if (!limit) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
    if (amount > limit.max) {
      return NextResponse.json(
        {
          ok: false,
          reason: "refund_exceeds_returned_goods",
          max: limit.max,
          message:
            `At most ${limit.max} for the returned items` +
            (limit.alreadyRefunded > 0 ? ` (${limit.alreadyRefunded} already refunded or promised on this order)` : "") +
            ". A return refunds goods only, never delivery or items the customer kept."
        },
        { status: 400 }
      );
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
    // Checked before anything changes: only sellers whose goods are in this
    // return, whole rupees within the courier cap.
    const raw: unknown[] = Array.isArray(body?.return_shipping) ? body.return_shipping : [];
    const items = (ret as { item_ids: string[] | null }).item_ids;
    const { data: lines } = await supabaseAdmin().from("order_items").select("id, seller_id").eq("order_id", ret.order_id);
    const sellersInReturn = new Set(
      ((lines ?? []) as Array<{ id: string; seller_id: string | null }>)
        .filter(l => l.seller_id && (!items || items.includes(l.id)))
        .map(l => l.seller_id as string)
    );
    for (const x of raw) {
      const e = x as { seller_id?: unknown; amount?: unknown };
      const amount = Number(e?.amount ?? 0);
      if (amount === 0) continue;
      if (typeof e?.seller_id !== "string" || !sellersInReturn.has(e.seller_id) || !Number.isInteger(amount) || amount < 0 || amount > 10000) {
        return NextResponse.json({ ok: false, reason: "invalid_return_shipping", message: "Return courier: whole rupees up to 10,000, for a seller in this return." }, { status: 400 });
      }
      returnShipping.push({ seller_id: e.seller_id, amount });
    }
    patch.status = "received";
    patch.received_at = now;
    if (note) patch.reviewer_note = note;
  } else if (action === "refund") {
    if (ret.status !== "received") {
      return NextResponse.json({ ok: false, reason: "wrong_state" }, { status: 400 });
    }
    const { data: order } = await sb
      .from("orders")
      .select("payment_method, payment_status, razorpay_payment_id")
      .eq("id", ret.order_id)
      .maybeSingle();
    const o = order as { payment_method: string; payment_status: string; razorpay_payment_id: string | null } | null;
    const amount = ret.refund_amount ?? 0;
    if (o?.payment_method === "razorpay" && o.razorpay_payment_id && amount > 0) {
      const r = await refundPayment(o.razorpay_payment_id, {
        amountPaise: amount * 100,
        notes: { reason: "return", return_id: id }
      });
      if (!r.ok) {
        await recordRefund({ order_id: ret.order_id, user_id: ret.user_id, return_id: id, cause: "return", amount, method: "razorpay", status: "failed", razorpay_payment_id: o.razorpay_payment_id, failure_reason: r.message });
        return NextResponse.json({ ok: false, reason: "razorpay_failed", message: r.message }, { status: 502 });
      }
      await recordRefund({ order_id: ret.order_id, user_id: ret.user_id, return_id: id, cause: "return", amount, method: "razorpay", razorpay_payment_id: o.razorpay_payment_id, razorpay_refund_id: r.refundId });
    } else if (amount > 0) {
      // Cash on delivery: nothing to reverse through Razorpay. The admin pays
      // the customer's UPI/bank and records the transfer reference.
      const reference = String(body?.reference ?? "").trim();
      if (!reference) return NextResponse.json({ ok: false, reason: "reference_required" }, { status: 400 });
      await recordRefund({ order_id: ret.order_id, user_id: ret.user_id, return_id: id, cause: "return", amount, method: ret.refund_upi ? "upi" : "bank", status: "processed", reference });
    }
    patch.status = "refunded";
    patch.refunded_at = now;
    if (note) patch.reviewer_note = note;
  } else {
    return NextResponse.json({ ok: false, reason: "invalid_action" }, { status: 400 });
  }

  const { error: updErr } = await sb.from("returns").update(patch).eq("id", id);
  if (updErr) return NextResponse.json({ ok: false, reason: updErr.message }, { status: 500 });

  // The return courier, charged to the seller (114). Its trigger takes it off
  // the parcel's settlement, or the seller's balance if that already posted.
  if (action === "receive" && returnShipping.length > 0) {
    const { error: shipErr } = await supabaseAdmin()
      .from("return_shipping_charges")
      .insert(returnShipping.map(r => ({ return_id: id, seller_id: r.seller_id, amount: r.amount, created_by: auth.userId, note: note ?? null })));
    if (shipErr) console.error("[returns] return courier charge not recorded:", shipErr.message);
  }

  // The order shows "refunded" only once refunds cover all of it — a partial
  // return leaves the rest of the order paid for.
  if (action === "refund") {
    await markOrderRefundedIfFull(ret.order_id);
    notifyRefund(ret.order_id, ret.refund_amount ?? null);
  } else {
    notifyReturnDecision(ret.order_id, patch.status as "approved" | "rejected" | "received");
  }

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: action === "refund" ? "refund" : "return",
    entity_id: id,
    action: auditAction,
    payload: {
      order_id: ret.order_id,
      ...(note ? { note } : {}),
      ...(action === "approve" ? { refund_amount: patch.refund_amount } : {}),
      ...(returnShipping.length ? { return_shipping: returnShipping } : {})
    }
  });

  return NextResponse.json({ ok: true });
}
