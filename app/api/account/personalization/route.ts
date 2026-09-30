import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getAuthUserIdFromRequest } from "@/features/cart/server";

// The signed-in customer's personalised-recommendations settings (migration 092).
//   GET                      → { enabled }
//   POST   { enabled }       → switch it on or off
//   DELETE                   → clear browsing history used for recommendations
//
// Clearing unlinks this account from its product views (user_id → null): the
// anonymous counts still feed "popular", but the views are no longer theirs.
// Purchases, cart and wishlist are the customer's own records and stay; with
// personalisation off they are simply not read for ranking.

async function auth(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  return userId ?? null;
}

export async function GET(req: Request) {
  const userId = await auth(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const { data } = await supabaseAdmin().from("user_profiles").select("personalized_recommendations").eq("user_id", userId).maybeSingle();
  const enabled = (data as { personalized_recommendations?: boolean } | null)?.personalized_recommendations !== false;
  return NextResponse.json({ ok: true, enabled }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const userId = await auth(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { enabled?: unknown };
  if (typeof body.enabled !== "boolean") return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  const { error } = await supabaseAdmin()
    .from("user_profiles")
    .update({ personalized_recommendations: body.enabled })
    .eq("user_id", userId);
  if (error) return NextResponse.json({ ok: false, reason: "failed" }, { status: 500 });
  return NextResponse.json({ ok: true, enabled: body.enabled });
}

export async function DELETE(req: Request) {
  const userId = await auth(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const { error } = await supabaseAdmin()
    .from("analytics_events")
    .update({ user_id: null })
    .eq("user_id", userId)
    .in("event_type", ["product_view", "product_click"]);
  if (error) return NextResponse.json({ ok: false, reason: "failed" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
