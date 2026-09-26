import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { unauthorizedJSON } from "@/lib/api-guard";

const VIA = new Set(["push", "banner", "centre"]);

// POST /api/notifications/opened  { id, via: "push" | "banner" | "centre" }
// The customer tapped a notification: in the tray, on the in-app banner, or
// in the notification centre. Records the first tap for Push analytics (080)
// and marks it read. Scoped to the caller; a later tap changes nothing.
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return unauthorizedJSON();

  const body = await req.json().catch(() => ({}));
  const id = typeof body?.id === "string" ? body.id : "";
  const via = typeof body?.via === "string" && VIA.has(body.via) ? body.via : null;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !via) return NextResponse.json({ ok: false, reason: "invalid" }, { status: 400 });

  const sb = supabaseAdmin();
  const now = new Date().toISOString();
  const { error } = await sb
    .from("notifications")
    .update({ opened_at: now, opened_via: via })
    .eq("id", id)
    .eq("user_id", userId)
    .is("opened_at", null);
  if (error) return NextResponse.json({ ok: false, reason: "server_error" }, { status: 500 });
  await sb.from("notifications").update({ read_at: now }).eq("id", id).eq("user_id", userId).is("read_at", null);
  return NextResponse.json({ ok: true });
}
