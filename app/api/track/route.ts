import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getAuthUserIdFromRequest } from "@/features/cart/server";

// POST /api/track  { event_type, path, session_id?, referrer?, product_id? }
// Public, fire-and-forget traffic beacon (page_view / product_view /
// product_click / checkout / order_success). Analytics must never break the
// page, so bad input and write failures are swallowed and we always answer 204.
//
// `product_click` is a click on a product card in a listing, search result or
// home rail — the step before the product page. Its `path` is the product page
// the click leads TO, not the page the click happened on, so the two product
// event types attribute to the same listing (migration 062).
const ALLOWED = new Set(["page_view", "product_view", "product_click", "checkout", "order_success"]);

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

  // product_id / seller_id are resolved in the database from `path`, against
  // products.slug (migration 062) — never taken from the request, so a beacon
  // cannot credit traffic to a listing it did not name.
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
