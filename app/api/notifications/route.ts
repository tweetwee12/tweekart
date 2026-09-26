import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { unauthorizedJSON } from "@/lib/api-guard";

// GET /api/notifications?category=orders&before=<iso>
// The signed-in customer's notification centre (migration 078): newest first,
// 30 at a time (`before` pages back), plus the unread count for the badge.
export async function GET(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return unauthorizedJSON();

  const sp = new URL(req.url).searchParams;
  const category = sp.get("category");
  const before = sp.get("before");
  const sb = supabaseAdmin();

  let q = sb
    .from("notifications")
    .select("id, type, category, title, body, image_url, entity_type, entity_id, deep_link, read_at, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(30);
  if (category && ["orders", "offers", "payments", "account"].includes(category)) q = q.eq("category", category);
  if (before && !Number.isNaN(Date.parse(before))) q = q.lt("created_at", before);

  const [{ data, error }, { count }] = await Promise.all([
    q,
    sb.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).is("read_at", null)
  ]);
  if (error) return NextResponse.json({ ok: false, reason: "server_error" }, { status: 500 });
  return NextResponse.json({ ok: true, items: data ?? [], unread: count ?? 0 });
}
