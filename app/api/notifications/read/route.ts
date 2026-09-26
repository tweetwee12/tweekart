import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { unauthorizedJSON } from "@/lib/api-guard";

// POST /api/notifications/read  { ids?: string[] }
// Marks the given notifications read — or all of them when `ids` is absent.
// Scoped to the caller, so ids belonging to someone else are simply ignored.
export async function POST(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return unauthorizedJSON();

  const body = await req.json().catch(() => ({}));
  const ids = Array.isArray(body?.ids) ? body.ids.filter((x: unknown): x is string => typeof x === "string").slice(0, 200) : null;

  let q = supabaseAdmin().from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", userId).is("read_at", null);
  if (ids) {
    if (ids.length === 0) return NextResponse.json({ ok: true });
    q = q.in("id", ids);
  }
  const { error } = await q;
  if (error) return NextResponse.json({ ok: false, reason: "server_error" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
