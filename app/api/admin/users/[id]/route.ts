import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { USER_ROLES, USER_STATUSES, type UserRole, type UserStatus } from "@/features/admin/server";

// PATCH /api/admin/users/[id]  { status?, role?, reason? }
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  if (id === auth.userId) {
    return NextResponse.json({ ok: false, reason: "cannot_edit_self" }, { status: 400 });
  }

  const body = await req.json().catch(() => ({}));
  const next: { status?: UserStatus; role?: UserRole } = {};

  if (typeof body?.status === "string") {
    if (!(USER_STATUSES as readonly string[]).includes(body.status)) {
      return NextResponse.json({ ok: false, reason: "invalid_status" }, { status: 400 });
    }
    next.status = body.status as UserStatus;
  }
  if (typeof body?.role === "string") {
    if (!(USER_ROLES as readonly string[]).includes(body.role)) {
      return NextResponse.json({ ok: false, reason: "invalid_role" }, { status: 400 });
    }
    next.role = body.role as UserRole;
  }
  if (Object.keys(next).length === 0) {
    return NextResponse.json({ ok: false, reason: "no_changes" }, { status: 400 });
  }

  const reason = String(body?.reason ?? "").trim();
  if (next.status === "suspended" && !reason) {
    return NextResponse.json({ ok: false, reason: "reason_required" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const { error } = await sb.from("user_profiles").update(next).eq("user_id", id);
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "seller",
    entity_id: id,
    action: next.status === "suspended" ? "suspend"
          : next.status === "active"    ? "unsuspend"
          : "status_override",
    payload: { ...next, reason }
  });

  return NextResponse.json({ ok: true });
}
