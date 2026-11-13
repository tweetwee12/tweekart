import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { getFinanceSettings } from "@/features/finance/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

const FIELDS: Record<string, [number, number]> = {
  product_gst_pct: [0, 40],
  fee_gst_pct: [0, 40],
  tds_pct: [0, 10],
  tds_no_pan_pct: [0, 20],
  tds_exempt_threshold: [0, 100_000_000],
  tcs_pct: [0, 5],
  settlement_hold_days: [0, 60],
  min_payout: [1, 1_000_000]
};

// POST /api/admin/finance/settings  { product_gst_pct?, commission_basis?, fee_gst_pct?, tds_pct?, … }
// Changes apply to orders placed from now on: every order keeps the rules it
// was placed under (order_financial_snapshots.rules). Audit-logged with the
// before and after.
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: auth.reason }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const [k, [min, max]] of Object.entries(FIELDS)) {
    if (body[k] === undefined) continue;
    const v = Number(body[k]);
    if (!Number.isFinite(v) || v < min || v > max) errors[k] = `Between ${min} and ${max}`;
    else patch[k] = k === "settlement_hold_days" || k === "min_payout" || k === "tds_exempt_threshold" ? Math.round(v) : v;
  }
  if (body.commission_basis !== undefined) {
    if (body.commission_basis === "exclusive" || body.commission_basis === "inclusive") patch.commission_basis = body.commission_basis;
    else errors.commission_basis = "exclusive or inclusive";
  }
  const deliverySwitch = typeof body.seller_pays_delivery === "boolean" ? body.seller_pays_delivery : null;
  if (Object.keys(errors).length) return NextResponse.json({ ok: false, errors }, { status: 400 });
  if (!Object.keys(patch).length && deliverySwitch === null) return NextResponse.json({ ok: true });

  const before = await getFinanceSettings();
  let listingsChanged = 0;
  if (deliverySwitch !== null && deliverySwitch !== before.seller_pays_delivery) {
    // Flips products.free_delivery on every listing and the default for new ones (084).
    const { data, error } = await supabaseAdmin().rpc("finance_set_seller_pays_delivery", { p_on: deliverySwitch });
    if (error) return NextResponse.json({ ok: false, reason: "server_error" }, { status: 500 });
    listingsChanged = Number(data ?? 0);
    patch.seller_pays_delivery = deliverySwitch;
  }
  const { error } = await supabaseAdmin()
    .from("finance_settings")
    .update({ ...patch, updated_at: new Date().toISOString(), updated_by: auth.userId })
    .eq("id", 1);
  if (error) return NextResponse.json({ ok: false, reason: "server_error" }, { status: 500 });
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "finance_settings",
    entity_id: null,
    action: "finance_settings_update",
    payload: { before, patch, listings_changed: listingsChanged }
  });
  return NextResponse.json({ ok: true, listings_changed: listingsChanged });
}
