import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

// POST /api/push/tokens  { token, platform: "android" }
// Ties this device's FCM token to the signed-in user. Upsert on the token, so
// a phone that changes hands moves to the new account (see 077).
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const token = String(body?.token ?? "").trim();
  const platform = String(body?.platform ?? "android");
  if (!token || token.length > 4096 || platform !== "android") {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }
  const { error } = await supabaseAdmin()
    .from("push_tokens")
    .upsert({ token, user_id: userId, platform, last_seen_at: new Date().toISOString() }, { onConflict: "token" });
  if (error) return NextResponse.json({ ok: false, reason: "server_error" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
