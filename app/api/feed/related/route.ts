import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { buildRelatedFeed } from "@/features/recommendations/server";
import { productCard } from "@/features/sdui/screens";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// POST /api/feed/related  { product_id, exclude?, activity?, pincode?, seed?, off?, format? }
//
// "You may also like" under a product page: products like this one, then the
// shopper's own feed, as one ranked id list plus its first page; further
// pages come from POST /api/feed/products. `activity` is the browser's own
// recent activity, used for this response only and never stored. Never cached.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    product_id?: unknown;
    exclude?: unknown;
    activity?: unknown;
    pincode?: unknown;
    seed?: unknown;
    off?: unknown;
    format?: unknown;
  };
  const productId = typeof body.product_id === "string" && UUID.test(body.product_id) ? body.product_id : null;
  if (!productId) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  // Ids (website) or slugs (app) of the product's own variation siblings.
  const exclude = (Array.isArray(body.exclude) ? body.exclude : [])
    .filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 200)
    .slice(0, 30);
  const userId = await getAuthUserIdFromRequest(req);
  try {
    const feed = await buildRelatedFeed({
      productId,
      exclude,
      userId,
      device: body.activity,
      pincode: typeof body.pincode === "string" ? body.pincode.trim() : null,
      seed: typeof body.seed === "string" ? body.seed : "",
      deviceOff: body.off === true
    });
    // The app renders SDUI product cards; the website renders Product rows.
    const out = body.format === "cards" ? { ...feed, items: feed.items.map(productCard) } : feed;
    return NextResponse.json({ ok: true, ...out }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("related_feed_failed", { error: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ ok: false, reason: "failed" }, { status: 500 });
  }
}
