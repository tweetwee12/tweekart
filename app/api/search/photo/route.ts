import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { imageSearchConfig as cfg, isImageSearchConfigured } from "@/features/image-search/config";
import { searchByPhoto } from "@/features/image-search/search";
import { productCard } from "@/features/sdui/screens";

// POST /api/search/photo   multipart/form-data
//   image      the (cropped) photo: JPEG, PNG or WebP, ≤ 6 MB
//   category   optional category slug        price_min / price_max  optional rupees
//   pincode    optional 6-digit PIN code     format  "cards" for the app's SDUI cards
//
// → { ok, ids, items, consumed, variants, categories, pincode, unserviceable }
//   Further pages: POST /api/feed/products { ids: ids.slice(consumed, …), pincode }.
//
// The photo exists only in memory for this request: it is not written to disk,
// R2 or the database, not logged, and not used for training. Website and app
// (Bearer token) both work; guests too, at a lower rate limit.

export const runtime = "nodejs";
export const maxDuration = 30;

const ERR: Record<string, { status: number; message: string }> = {
  disabled: { status: 503, message: "Search by photo isn't available right now. Try searching by name." },
  index_not_ready: { status: 503, message: "Search by photo isn't available yet. Try searching by name." },
  service_unavailable: { status: 503, message: "Search by photo isn't available right now. Try searching by name." },
  busy: { status: 503, message: "Lots of people are searching right now. Please try again in a moment." },
  rate_limited: { status: 429, message: "You've searched by photo a lot in a short time. Please wait a few minutes." },
  too_large: { status: 413, message: "That photo is too large. Try a smaller one, or crop it." },
  bad_image: { status: 415, message: "We couldn't read that photo. Use a JPEG, PNG or WebP image." },
  bad_request: { status: 400, message: "Choose a photo to search with." }
};

function fail(reason: keyof typeof ERR | string) {
  const e = ERR[reason] ?? ERR.service_unavailable;
  return NextResponse.json({ ok: false, reason, message: e.message }, { status: e.status, headers: { "Cache-Control": "no-store" } });
}

function sniff(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50)
    return "image/webp";
  return null;
}

/** Guests are limited by a one-way hash of their address; the address itself is never stored. */
function guestKey(req: Request): string {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip")?.trim() || "unknown";
  return "photo:ip:" + createHash("sha256").update(`${process.env.CRON_SECRET ?? "tk"}|${ip}`).digest("hex").slice(0, 32);
}

const num = (v: FormDataEntryValue | null) => {
  const n = typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
};

export async function POST(req: Request) {
  if (!isImageSearchConfigured()) return fail("disabled");

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > cfg.maxUploadBytes + 64 * 1024) return fail("too_large");

  const userId = await getAuthUserIdFromRequest(req);
  const { data: allowed, error: rlErr } = await supabaseAdmin().rpc("rate_limit_take", {
    p_key: userId ? `photo:u:${userId}` : guestKey(req),
    p_window_s: cfg.rateLimit.windowS,
    p_max: userId ? cfg.rateLimit.user : cfg.rateLimit.guest
  });
  if (!rlErr && allowed === false) return fail("rate_limited");

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail("bad_request");
  }
  const file = form.get("image");
  if (!(file instanceof Blob) || file.size === 0) return fail("bad_request");
  if (file.size > cfg.maxUploadBytes) return fail("too_large");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniff(bytes);
  if (!type) return fail("bad_image");

  const priceMin = num(form.get("price_min"));
  const priceMax = num(form.get("price_max"));
  const category = typeof form.get("category") === "string" ? String(form.get("category")).slice(0, 100) || null : null;
  const pincode = typeof form.get("pincode") === "string" ? String(form.get("pincode")).trim() : null;

  try {
    const result = await searchByPhoto({ bytes, contentType: type, filters: { category, priceMin, priceMax }, pincode });
    if (!result.ok) return fail(result.reason);
    const out = form.get("format") === "cards" ? { ...result, items: result.items.map(productCard) } : result;
    return NextResponse.json(out, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    // Deliberately no details: nothing about the photo goes to the logs.
    console.error("photo_search_failed");
    return fail("service_unavailable");
  } finally {
    bytes.fill(0);
  }
}
