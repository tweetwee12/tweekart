import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getAuthUserIdFromRequest } from "@/features/cart/server";

// POST /api/track  { event_type, path, session_id?, referrer? }
// Public, fire-and-forget traffic beacon (page_view / product_view / checkout /
// order_success). Analytics must never break the page, so bad input and write
// failures are swallowed and we always answer 204.
const ALLOWED = new Set(["page_view", "product_view", "checkout", "order_success"]);

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const eventType = String(body?.event_type ?? "");
  const path = String(body?.path ?? "");

  if (!ALLOWED.has(eventType) || !path || path.length > 512) {
    return new NextResponse(null, { status: 204 });
  }

  const sessionId = body?.session_id ? String(body.session_id).slice(0, 64) : null;
  const referrer = body?.referrer ? String(body.referrer).slice(0, 512) : null;
  const userId = await getAuthUserIdFromRequest(req).catch(() => null);

  try {
    await supabaseAdmin().from("analytics_events").insert({
      event_type: eventType,
      path,
      session_id: sessionId,
      user_id: userId,
      referrer
    });
  } catch {
    // ignore — never surface analytics write errors to the client
  }

  return new NextResponse(null, { status: 204 });
}
