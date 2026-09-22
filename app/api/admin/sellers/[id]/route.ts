import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import type { DeleteSellerResult } from "@/features/admin/seller-delete";

// DELETE /api/admin/sellers/[id]  { confirm: "<business name>" }
//
// Removes a seller account outright. All of the data work happens inside the
// delete_seller_account() RPC (migration 072) so it is one transaction across
// the ~20 tables a seller touches — see that migration for what is removed,
// what is refused, and why. This route adds the three things SQL cannot do:
//
//  1. the admin guard,
//  2. the typed-name confirmation, so a stray click can't delete a seller, and
//  3. deleting the Supabase Auth user, which lives outside the database.
//
// A seller who has ever sold is refused with 409 + reason 'has_sales'; the
// panel shows what is holding them and offers Suspend instead.
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  const { id } = await params;

  const body = await req.json().catch(() => ({}));
  const confirm = String(body?.confirm ?? "").trim();
  if (!confirm) return NextResponse.json({ ok: false, reason: "confirm_required" }, { status: 400 });

  const sb = await supabaseServer();

  // The confirmation is checked against the stored name before anything runs,
  // so a request naming the wrong seller can't delete a different one.
  const { data: seller } = await sb
    .from("sellers")
    .select("business_name")
    .eq("user_id", id)
    .maybeSingle();
  if (!seller) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });

  const businessName = (seller as { business_name: string }).business_name;
  if (confirm.toLowerCase() !== businessName.trim().toLowerCase()) {
    return NextResponse.json({ ok: false, reason: "confirm_mismatch" }, { status: 400 });
  }

  const { data, error } = await sb.rpc("delete_seller_account", { p_seller_id: id });
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });

  const result = data as DeleteSellerResult;
  if (!result?.ok) {
    // 'has_sales' is the seller being permanent, not the caller being wrong —
    // 409, so the panel can tell the two apart from the status alone.
    const status = result?.reason === "has_sales" ? 409 : 404;
    return NextResponse.json(result ?? { ok: false, reason: "not_found" }, { status });
  }

  // The rows are gone and committed. Now the login, which Postgres does not
  // own: only when the RPC said this person has no history of their own.
  // If this fails the account is still deleted — an orphaned auth user can
  // sign in but has no profile and no seller row, so it grants nothing. Report
  // it rather than pretending the whole thing failed.
  let authUserDeleted = false;
  let authUserError: string | null = null;
  if (!result.keeps_login) {
    const { error: delErr } = await supabaseAdmin().auth.admin.deleteUser(id);
    if (delErr) authUserError = delErr.message;
    else authUserDeleted = true;
  }

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "seller",
    entity_id: id,
    action: "seller_delete",
    payload: {
      business_name: result.business_name,
      seller_code: result.seller_code,
      kept_login: result.keeps_login,
      auth_user_deleted: authUserDeleted,
      auth_user_error: authUserError,
      deleted: result.deleted
    }
  });

  return NextResponse.json({ ...result, auth_user_deleted: authUserDeleted, auth_user_error: authUserError });
}
