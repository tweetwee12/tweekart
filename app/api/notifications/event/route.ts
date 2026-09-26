import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { unauthorizedJSON } from "@/lib/api-guard";

const EVENTS = new Set(["product_view", "add_to_cart", "checkout_started"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The app tags events for 24 hours after a tap; allow a little clock slack.
const MAX_AFTER_OPEN_MS = 26 * 3_600_000;

// POST /api/notifications/event  { notification_id, event, product_id? }
// What a customer did after tapping a notification, for the Push analytics
// funnel (migration 081). Only counted for the caller's own notification,
// after they opened it and within the attribution window; repeats are
// ignored by the unique index.
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return unauthorizedJSON();

  const body = await req.json().catch(() => ({}));
  const notificationId = typeof body?.notification_id === "string" ? body.notification_id : "";
  const event = typeof body?.event === "string" && EVENTS.has(body.event) ? body.event : null;
  const productId = typeof body?.product_id === "string" && UUID.test(body.product_id) ? body.product_id : null;
  if (!UUID.test(notificationId) || !event) return NextResponse.json({ ok: false, reason: "invalid" }, { status: 400 });

  const sb = supabaseAdmin();
  const { data: n } = await sb.from("notifications").select("opened_at").eq("id", notificationId).eq("user_id", userId).maybeSingle();
  const openedAt = (n as { opened_at: string | null } | null)?.opened_at;
  if (!openedAt || Date.now() - Date.parse(openedAt) > MAX_AFTER_OPEN_MS) return NextResponse.json({ ok: true, counted: false });

  const { error } = await sb.from("notification_events").insert({ notification_id: notificationId, user_id: userId, event, product_id: productId });
  if (error) {
    // The unique index (on an expression, so upsert cannot target it) turns a
    // repeat into 23505: already counted.
    if (error.code === "23505") return NextResponse.json({ ok: true, counted: false });
    return NextResponse.json({ ok: false, reason: "server_error" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, counted: true });
}
