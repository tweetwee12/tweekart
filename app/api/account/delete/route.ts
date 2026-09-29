import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { writeAuditLog } from "@/features/admin/audit";

// POST /api/account/delete  { confirm: "DELETE" }
//
// The signed-in customer deletes their own account — website (cookie) or app
// (Bearer token). Google Play requires this for any app with sign-in. The data
// work is delete_customer_account() (migration 091), one transaction; this
// route adds the confirmation and deletes the Supabase Auth login, which
// lives outside the database. Orders and returns are kept as tax records.
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  if (String(body?.confirm ?? "").trim().toUpperCase() !== "DELETE") {
    return NextResponse.json({ ok: false, reason: "confirm_required" }, { status: 400 });
  }

  const sb = supabaseAdmin();
  const { data, error } = await sb.rpc("delete_customer_account", { p_user_id: userId });
  if (error) {
    console.error("account_delete_failed", { user: userId, error: error.message });
    return NextResponse.json({ ok: false, reason: "failed" }, { status: 500 });
  }
  const result = data as { ok: boolean; reason?: string; count?: number; deleted?: Record<string, number> };
  if (!result?.ok) return NextResponse.json(result, { status: 409 });

  // The rows are gone. Now the login; push tokens and notifications cascade
  // with it. If this fails the person has no profile left, so an orphaned
  // login grants nothing — but say so rather than claim success.
  const { error: authErr } = await sb.auth.admin.deleteUser(userId);

  await writeAuditLog({
    actor_user_id: userId,
    entity_type: "customer",
    entity_id: userId,
    action: "account_self_delete",
    payload: { deleted: result.deleted ?? {}, auth_user_deleted: !authErr, auth_user_error: authErr?.message ?? null }
  }).catch(() => undefined);

  if (authErr) {
    console.error("account_delete_auth_failed", { user: userId, error: authErr.message });
    return NextResponse.json({ ok: false, reason: "login_not_removed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
