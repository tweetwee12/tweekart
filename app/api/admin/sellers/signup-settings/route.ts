import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { setSellerSignupSettings, type SellerSignupSettingsPatch } from "@/features/seller/signup-settings";

// PATCH /api/admin/sellers/signup-settings
//   { require_gst_verification?: boolean, allow_seller_registration?: boolean }
export async function PATCH(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const patch: SellerSignupSettingsPatch = {};
  for (const key of ["require_gst_verification", "allow_seller_registration"] as const) {
    if (body?.[key] === undefined) continue;
    if (typeof body[key] !== "boolean") {
      return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
    }
    patch[key] = body[key];
  }
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }

  const result = await setSellerSignupSettings(patch, auth.userId);
  if (!result.ok) return NextResponse.json({ ok: false, reason: "save_failed" }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "seller_signup_settings",
    entity_id: null,
    action: "seller_signup_settings_update",
    payload: patch
  });
  return NextResponse.json({ ok: true, ...patch });
}
