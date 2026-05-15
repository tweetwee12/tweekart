import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

const KINDS = ["percent", "flat", "free_shipping"] as const;

// POST /api/admin/coupons — create a coupon
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });

  const body = await req.json().catch(() => ({}));

  const code = String(body?.code ?? "").trim().toUpperCase();
  if (!code || !/^[A-Z0-9_-]{3,32}$/.test(code)) {
    return NextResponse.json({ ok: false, reason: "invalid_code" }, { status: 400 });
  }

  const kind = body?.kind;
  if (!(KINDS as readonly string[]).includes(kind)) {
    return NextResponse.json({ ok: false, reason: "invalid_kind" }, { status: 400 });
  }

  const value = Number(body?.value);
  if (!Number.isFinite(value) || value < 0) {
    return NextResponse.json({ ok: false, reason: "invalid_value" }, { status: 400 });
  }
  if (kind === "percent" && (value < 1 || value > 100)) {
    return NextResponse.json({ ok: false, reason: "percent_out_of_range" }, { status: 400 });
  }
  if (kind === "free_shipping" && value !== 0) {
    return NextResponse.json({ ok: false, reason: "free_shipping_value_must_be_zero" }, { status: 400 });
  }

  const row = {
    code,
    kind,
    value: Math.round(value),
    min_subtotal: Math.max(0, Math.round(Number(body?.min_subtotal ?? 0))),
    max_discount: body?.max_discount != null && body.max_discount !== ""
      ? Math.max(0, Math.round(Number(body.max_discount))) : null,
    valid_from: body?.valid_from || null,
    valid_to: body?.valid_to || null,
    usage_limit: body?.usage_limit != null && body.usage_limit !== ""
      ? Math.max(1, Math.round(Number(body.usage_limit))) : null,
    per_user_limit: Math.max(1, Math.round(Number(body?.per_user_limit ?? 1))),
    first_order_only: !!body?.first_order_only,
    active: body?.active === false ? false : true
  };

  const sb = await supabaseServer();
  const { data, error } = await sb.from("coupons").insert(row).select("id").single();
  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({ ok: false, reason: "code_already_exists" }, { status: 409 });
    }
    return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });
  }

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "coupon",
    entity_id: data.id,
    action: "coupon_create",
    payload: { code, kind, value: row.value }
  });

  return NextResponse.json({ ok: true, id: data.id });
}
