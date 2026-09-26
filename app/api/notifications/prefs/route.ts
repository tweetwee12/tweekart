import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { unauthorizedJSON } from "@/lib/api-guard";

// GET  /api/notifications/prefs → { reminders, offers }
// POST /api/notifications/prefs   { reminders?, offers? }
// What the customer lets us send beyond order, payment, return and security
// messages (migration 079). No row = both on.
export async function GET(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return unauthorizedJSON();
  const { data } = await supabaseAdmin().from("notification_prefs").select("reminders, offers").eq("user_id", userId).maybeSingle();
  const p = data as { reminders: boolean; offers: boolean } | null;
  return NextResponse.json({ ok: true, reminders: p?.reminders ?? true, offers: p?.offers ?? true });
}

export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return unauthorizedJSON();
  const body = await req.json().catch(() => ({}));
  const patch: Record<string, unknown> = { user_id: userId, updated_at: new Date().toISOString() };
  if (typeof body?.reminders === "boolean") patch.reminders = body.reminders;
  if (typeof body?.offers === "boolean") patch.offers = body.offers;
  const { error } = await supabaseAdmin().from("notification_prefs").upsert(patch, { onConflict: "user_id" });
  if (error) return NextResponse.json({ ok: false, reason: "server_error" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
