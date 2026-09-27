import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { setGstVerificationRequired } from "@/features/seller/signup-settings";

// PATCH /api/admin/sellers/signup-settings  { require_gst_verification: boolean }
export async function PATCH(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  if (typeof body?.require_gst_verification !== "boolean") {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }
  const required = body.require_gst_verification as boolean;

  const result = await setGstVerificationRequired(required, auth.userId);
  if (!result.ok) return NextResponse.json({ ok: false, reason: "save_failed" }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "seller_signup_settings",
    entity_id: null,
    action: "seller_signup_settings_update",
    payload: { require_gst_verification: required }
  });
  return NextResponse.json({ ok: true, require_gst_verification: required });
}
