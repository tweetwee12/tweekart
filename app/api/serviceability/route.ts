import { NextResponse } from "next/server";
import { checkServiceability } from "@/lib/serviceability";
import { checkItemsAvailability, checkProductAvailability } from "@/features/shipping/availability";

// GET /api/serviceability?pincode=XXXXXX[&slug=<product-slug>]
//
// Without `slug`: the generic "do we deliver here at all" check, used wherever
// no specific product is in play.
//
// With `slug`: the answer for THAT product — rated on its own weight and box
// (migration 056), so the ETA and COD line are true for the thing the customer
// is looking at rather than for a nominal small parcel.
//
// Safe to call publicly: no auth, no PII, and it returns only what the customer
// pays for delivery. The courier's rate to us is never exposed here.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const pincode = url.searchParams.get("pincode") ?? "";
  const slug = url.searchParams.get("slug")?.trim();

  if (slug) {
    return NextResponse.json(await checkProductAvailability(slug, pincode));
  }
  return NextResponse.json(await checkServiceability(pincode));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ITEMS = 50;

// POST /api/serviceability  { pincode, items: [{ product_id, qty }] }
//
// The checkout check: whether every seller's box in the basket reaches the
// pincode, each from that seller's own pickup address. Same public contract as
// GET — no auth, no PII, never the courier's rate.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const pincode = String(body?.pincode ?? "");
  const raw: unknown[] = Array.isArray(body?.items) ? body.items : [];
  const items = raw
    .map(i => i as { product_id?: unknown; qty?: unknown })
    .filter(i => typeof i.product_id === "string" && UUID_RE.test(i.product_id))
    .slice(0, MAX_ITEMS)
    .map(i => ({
      product_id: i.product_id as string,
      qty: Math.min(999, Math.max(1, Math.floor(Number(i.qty)) || 1))
    }));
  return NextResponse.json(await checkItemsAvailability(pincode, items));
}
