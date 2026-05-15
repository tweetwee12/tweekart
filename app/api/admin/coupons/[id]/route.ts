import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

// PATCH /api/admin/coupons/[id]  { active?: boolean, ...other editable fields }
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));

  const patch: Record<string, unknown> = {};
  if (typeof body?.active === "boolean") patch.active = body.active;
  if (body?.value != null) patch.value = Math.max(0, Math.round(Number(body.value)));
  if (body?.min_subtotal != null) patch.min_subtotal = Math.max(0, Math.round(Number(body.min_subtotal)));
  if (body?.max_discount === null || body?.max_discount === "") patch.max_discount = null;
  else if (body?.max_discount != null) patch.max_discount = Math.max(0, Math.round(Number(body.max_discount)));
  if (body?.valid_from === null || body?.valid_from === "") patch.valid_from = null;
  else if (body?.valid_from) patch.valid_from = body.valid_from;
  if (body?.valid_to === null || body?.valid_to === "") patch.valid_to = null;
  else if (body?.valid_to) patch.valid_to = body.valid_to;
  if (body?.usage_limit === null || body?.usage_limit === "") patch.usage_limit = null;
  else if (body?.usage_limit != null) patch.usage_limit = Math.max(1, Math.round(Number(body.usage_limit)));
  if (body?.per_user_limit != null) patch.per_user_limit = Math.max(1, Math.round(Number(body.per_user_limit)));
  if (typeof body?.first_order_only === "boolean") patch.first_order_only = body.first_order_only;

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ ok: false, reason: "no_changes" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const { error } = await sb.from("coupons").update(patch).eq("id", id);
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "coupon",
    entity_id: id,
    action: "coupon_update",
    payload: patch
  });

  return NextResponse.json({ ok: true });
}

// DELETE /api/admin/coupons/[id]
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;

  const sb = await supabaseServer();
  // Don't delete coupons with redemptions — disable instead.
  const { count } = await sb
    .from("coupon_redemptions")
    .select("id", { count: "exact", head: true })
    .eq("coupon_id", id);
  if ((count ?? 0) > 0) {
    return NextResponse.json({ ok: false, reason: "has_redemptions_disable_instead" }, { status: 400 });
  }

  const { error } = await sb.from("coupons").delete().eq("id", id);
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "coupon",
    entity_id: id,
    action: "coupon_delete",
    payload: {}
  });

  return NextResponse.json({ ok: true });
}
