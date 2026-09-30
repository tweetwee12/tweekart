import { NextResponse } from "next/server";
import { feedPage } from "@/features/recommendations/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// POST /api/feed/products  { ids: string[], pincode? }
//
// The next page of a ranked homepage feed: the client sends the next ids from
// the list /api/feed/home gave it, in order; this returns up to 50 live,
// in-stock (and, with a pincode, deliverable) cards in that order, and how
// many ids it consumed. Only public product data; no user data involved.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { ids?: unknown; pincode?: unknown };
  const ids = (Array.isArray(body.ids) ? body.ids : []).filter((x): x is string => typeof x === "string" && UUID.test(x)).slice(0, 150);
  if (ids.length === 0) return NextResponse.json({ ok: true, items: [], consumed: 0, unserviceable: false });
  try {
    const page = await feedPage(ids, typeof body.pincode === "string" ? body.pincode.trim() : null);
    return NextResponse.json({ ok: true, ...page }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("feed_page_failed", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ ok: false, reason: "failed" }, { status: 500 });
  }
}
