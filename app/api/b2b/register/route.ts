import { NextResponse } from "next/server";
import { getAuthUserId } from "@/features/cart/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

// POST /api/b2b/register
// Self-serve B2B onboarding: promotes the signed-in user to a verified
// b2b_buyer with instant portal access (no admin approval, GST not required —
// product decision). Uses the service-role client because user_profiles role
// changes are not writable by the user-scoped (RLS) client.
//
// Safety rails:
//  - never downgrades a privileged role (admin / seller / agent)
//  - never reactivates a suspended account
//  - idempotent: re-running just re-affirms b2b_buyer + verified
export async function POST() {
  const userId = await getAuthUserId();
  if (!userId) {
    return NextResponse.json({ ok: false, reason: "unauthenticated" }, { status: 401 });
  }

  const sb = supabaseAdmin();
  const { data: existing } = await sb
    .from("user_profiles")
    .select("role, status")
    .eq("user_id", userId)
    .maybeSingle();

  if (existing && ["admin", "seller", "agent"].includes(existing.role)) {
    return NextResponse.json(
      { ok: false, reason: "role_conflict", role: existing.role },
      { status: 409 }
    );
  }
  if (existing?.status === "suspended") {
    return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });
  }

  const { error } = await sb
    .from("user_profiles")
    .upsert(
      { user_id: userId, role: "b2b_buyer", status: "active", b2b_verified: true },
      { onConflict: "user_id" }
    );
  if (error) {
    console.error("[b2b register] user_profiles upsert failed:", error);
    return NextResponse.json({ ok: false, reason: "db_error" }, { status: 500 });
  }

  return NextResponse.json({ ok: true, role: "b2b_buyer" });
}
