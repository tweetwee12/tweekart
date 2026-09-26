import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { supabaseAdmin } from "@/lib/supabase/admin";

// POST /api/admin/finance/fee-rules
//   { action: "create", label, basis: "per_item" | "per_parcel", amount, category_id? }
//   { action: "end", id }  — stops a rule from now; orders already placed keep it.
// Rules are never edited in place, so what an order was charged stays explainable.
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: auth.reason }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const sb = supabaseAdmin();

  if (body.action === "end") {
    const id = String(body.id ?? "");
    const { data, error } = await sb
      .from("platform_fee_rules")
      .update({ active: false, effective_to: new Date().toISOString() })
      .eq("id", id)
      .eq("active", true)
      .select("*")
      .maybeSingle();
    if (error || !data) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
    await writeAuditLog({ actor_user_id: auth.userId, entity_type: "platform_fee_rule", entity_id: id, action: "fee_rule_end", payload: data as Record<string, unknown> });
    return NextResponse.json({ ok: true });
  }

  const label = String(body.label ?? "").trim();
  const basis = body.basis === "per_parcel" ? "per_parcel" : body.basis === "per_item" ? "per_item" : null;
  const amount = Number(body.amount);
  const categoryId = typeof body.category_id === "string" && body.category_id ? body.category_id : null;
  const errors: Record<string, string> = {};
  if (!label) errors.label = "Required";
  if (!basis) errors.basis = "Per item or per parcel";
  if (!Number.isFinite(amount) || amount < 0 || amount > 10_000) errors.amount = "₹0 – ₹10,000";
  if (Object.keys(errors).length) return NextResponse.json({ ok: false, errors }, { status: 400 });
  const { data, error } = await sb
    .from("platform_fee_rules")
    .insert({ label, basis, amount, category_id: categoryId, created_by: auth.userId })
    .select("*")
    .single();
  if (error) return NextResponse.json({ ok: false, reason: "server_error" }, { status: 500 });
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "platform_fee_rule",
    entity_id: (data as { id: string }).id,
    action: "fee_rule_create",
    payload: data as Record<string, unknown>
  });
  return NextResponse.json({ ok: true });
}
