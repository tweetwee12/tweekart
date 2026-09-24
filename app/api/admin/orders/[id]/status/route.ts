import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { isAllowedOrderStatus } from "@/features/admin/server";
import { cancelOrderShipments } from "@/features/shipping/booking";
import { notifyOrderStatus } from "@/features/notifications/order-push";

// POST /api/admin/orders/[id]/status  { type: "b2c" | "b2b", next: status, reason: string }
// Admin can override at any time — but the reason MUST be supplied and is audit-logged.
// Cancellation after "packed" is explicitly allowed per spec, still requires a reason.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const type = body?.type;
  const next = String(body?.next ?? "");
  const reason = String(body?.reason ?? "").trim();
  if (!reason) return NextResponse.json({ ok: false, reason: "reason_required" }, { status: 400 });
  if (type !== "b2c" && type !== "b2b") return NextResponse.json({ ok: false, reason: "bad_type" }, { status: 400 });

  const sb = await supabaseServer();
  const table = type === "b2c" ? "orders" : "b2b_orders";

  if (type === "b2c" && !isAllowedOrderStatus(next)) {
    return NextResponse.json({ ok: false, reason: "bad_status" }, { status: 400 });
  }

  const { data: before } = await sb.from(table).select("status").eq("id", id).maybeSingle();
  if (!before) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });

  // Stamp delivered_at on the delivered transition so the return-window and
  // payout-eligibility windows can be computed (PRD §14.4, §14.5).
  const patch: Record<string, unknown> = { status: next };
  if (next === "delivered") patch.delivered_at = new Date().toISOString();

  const { error } = await sb.from(table).update(patch).eq("id", id);
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });

  // For B2B orders delivered transition: flip the referring agent's pending
  // earn entry to confirmed so it counts toward the withdrawable balance.
  if (type === "b2b" && next === "delivered") {
    await sb.rpc("confirm_agent_referral", { p_b2b_order_id: id });
  }
  // Cancellation reverses any pending/confirmed agent earnings AND restores
  // the stock that was reserved at B2B order creation.
  if (type === "b2b" && next === "cancelled") {
    await sb.rpc("reverse_agent_referral", {
      p_b2b_order_id: id,
      p_note: `Order cancelled by admin: ${reason}`
    });
    await sb.rpc("restore_b2b_order_stock", { p_b2b_order_id: id });
  }
  // A cancelled B2C order must not leave a courier booked to collect it. The
  // cancel still stands if Ekart refuses; the refusals are returned and
  // logged so someone can cancel those bookings in the Ekart portal.
  const shipmentCancelFailures =
    type === "b2c" && next === "cancelled" ? await cancelOrderShipments(id) : [];

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: type === "b2c" ? "order" : "b2b_order",
    entity_id: id,
    action: "status_override",
    payload: {
      from: before.status,
      to: next,
      reason,
      ...(shipmentCancelFailures.length > 0 ? { shipment_cancel_failures: shipmentCancelFailures } : {})
    }
  });
  if (type === "b2c" && before.status !== next) notifyOrderStatus(id, next);
  if (shipmentCancelFailures.length > 0) {
    return NextResponse.json({ ok: true, shipment_cancel_failures: shipmentCancelFailures });
  }
  return NextResponse.json({ ok: true });
}
