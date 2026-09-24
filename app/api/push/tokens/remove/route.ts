import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

// POST /api/push/tokens/remove  { token }
// Sign-out on the Android app. Deliberately unauthenticated — the session may
// already be gone by the time this runs, and only the device holding the
// token knows it, so knowing it is the proof.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const token = String(body?.token ?? "").trim();
  if (!token || token.length > 4096) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  await supabaseAdmin().from("push_tokens").delete().eq("token", token);
  return NextResponse.json({ ok: true });
}
