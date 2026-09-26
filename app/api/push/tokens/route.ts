import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { notifyNewDevice, notifyWelcome } from "@/features/notifications/account-push";
import { supabaseAdmin } from "@/lib/supabase/admin";

// POST /api/push/tokens  { token, platform: "android", app_version? }
// Ties this device's FCM token to the signed-in user. Upsert on the token, so
// a phone that changes hands moves to the new account (see 077).
//
// Registration is also the moment an account first reaches the app (welcome,
// once ever) and the moment a new device appears (tell the account's other
// devices — not this one).
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const token = String(body?.token ?? "").trim();
  const platform = String(body?.platform ?? "android");
  const appVersion = typeof body?.app_version === "string" ? body.app_version.slice(0, 40) : null;
  if (!token || token.length > 4096 || platform !== "android") {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }
  const sb = supabaseAdmin();
  const [{ data: existing }, { data: others }] = await Promise.all([
    sb.from("push_tokens").select("user_id").eq("token", token).maybeSingle(),
    sb.from("push_tokens").select("token").eq("user_id", userId).neq("token", token).limit(1)
  ]);
  const { error } = await sb
    .from("push_tokens")
    .upsert({ token, user_id: userId, platform, app_version: appVersion, last_seen_at: new Date().toISOString() }, { onConflict: "token" });
  if (error) return NextResponse.json({ ok: false, reason: "server_error" }, { status: 500 });

  const newToThisAccount = (existing as { user_id: string } | null)?.user_id !== userId;
  notifyWelcome(userId);
  if (newToThisAccount && (others ?? []).length > 0) notifyNewDevice(userId, token);
  return NextResponse.json({ ok: true });
}
