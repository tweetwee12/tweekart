import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { applyTracking } from "@/features/shipping/tracking";
import { toTrackEvent } from "@/lib/shipment-tracking";

// POST /api/courier/ekart?key=<EKART_WEBHOOK_KEY> — Ekart's `track_updated`
// webhook (registered with POST /api/v2/webhook; see _dbtools/ekart-webhook.mjs).
//
// Ekart signs pushes with an HMAC of the body using the webhook secret, but its
// spec does not say which header carries the signature. So the shared key sits
// in the URL we register instead, which we control and can check exactly.
//
// Payload: { id: <Ekart tracking id>, status: "In Transit", wbn, orderNumber,
// edd, ctime, desc, ... }. Unknown ids still get a 200, or Ekart keeps retrying.

export const runtime = "nodejs";

function authorised(req: Request): boolean {
  const expected = process.env.EKART_WEBHOOK_KEY ?? "";
  const given = new URL(req.url).searchParams.get("key") ?? "";
  if (!expected || given.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

export async function POST(req: Request) {
  if (!authorised(req)) return NextResponse.json({ ok: false }, { status: 401 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const trackingId = body?.id != null ? String(body.id) : "";
  if (!trackingId) return NextResponse.json({ ok: true, ignored: "no_id" });

  const status = typeof body?.status === "string" ? body.status : null;
  const edd = Number(body?.edd);
  // The push is itself one tracking update (status, desc, location, ctime).
  const event = toTrackEvent(body);

  try {
    const outcome = await applyTracking({
      trackingId,
      status,
      edd: Number.isFinite(edd) ? edd : null,
      events: event ? [event] : []
    });
    return NextResponse.json({ ok: true, ...outcome });
  } catch (e) {
    console.error("ekart_tracking_failed", { trackingId, status, error: e instanceof Error ? e.message : e });
    // A 5xx makes Ekart retry, which is what a database blip needs.
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
