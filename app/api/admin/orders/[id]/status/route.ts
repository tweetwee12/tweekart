import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { isAllowedOrderStatus } from "@/features/admin/server";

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

  const { error } = await sb.from(table).update({ status: next }).eq("id", id);
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: type === "b2c" ? "order" : "b2b_order",
    entity_id: id,
    action: "status_override",
    payload: { from: before.status, to: next, reason }
  });
  return NextResponse.json({ ok: true });
}
