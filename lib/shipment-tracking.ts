/**
 * What an Ekart tracking status means for a parcel (migration 067).
 *
 * Ekart reports statuses as words ("In Transit", "Out for Delivery", …, the
 * `swift_status` list in docs/ekart/openapi.yaml). Only a few move a parcel:
 *
 *   shipped    the courier has it (picked up, in transit, out for delivery, a
 *              failed attempt or delay that will be retried)
 *   delivered  the customer has it
 *   cancelled  the shipment was cancelled before pickup
 *   returning  it is going back to the seller (RTO) — recorded and shown, but
 *              the parcel is not moved: a return needs a person to decide on
 *              the refund
 *
 * Anything else (order placed, pickup scheduled/pending, out for pickup, not
 * picked, lost, damaged, not serviceable) is recorded as tracking text only.
 * Pure, so it can be tested without a server.
 */

export type TrackingEffect = "shipped" | "delivered" | "cancelled" | "returning" | null;

const IN_COURIER_HANDS = /\b(PICKED UP|SHIPPED|IN TRANSIT|OUT FOR DELIVERY|REACHED|UNDELIVERED|DELAYED|MISROUTED)\b/;

export function trackingEffect(status: string | null | undefined): TrackingEffect {
  const s = (status ?? "").trim().toUpperCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  // Returns first: "RTO Delivered" is not a delivery, "RTO In Transit" not a shipment.
  if (/\bRTO\b|RETURN/.test(s)) return "returning";
  if (s === "DELIVERED") return "delivered";
  if (/^(SELLER |PICKUP )?CANCELL?ED$/.test(s)) return "cancelled";
  if (IN_COURIER_HANDS.test(s)) return "shipped";
  return null;
}

/**
 * The return is over: Ekart has handed the parcel back to the seller ("RTO
 * Delivered" — delivered to origin). Every other RTO status means it is still
 * on its way back, or the return itself failed.
 */
export function isBackWithSeller(status: string | null | undefined): boolean {
  const s = (status ?? "").trim().toUpperCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  return s === "RTO DELIVERED";
}

/** Public tracking page for an Ekart shipment. */
export function trackingUrl(trackingId: string): string {
  return `https://app.elite.ekartlogistics.in/track/${encodeURIComponent(trackingId)}`;
}

/** One tracking update as Ekart reports it (a track.details[] entry or a webhook push). */
export type TrackEvent = { status: string; desc: string | null; location: string | null; ctime: number };

/** Ekart's event → TrackEvent; null when it has no status or no time (epoch ms). */
export function toTrackEvent(raw: unknown): TrackEvent | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const status = typeof r.status === "string" ? r.status.trim() : "";
  const ctime = Number(r.ctime);
  if (!status || !Number.isFinite(ctime) || ctime <= 0) return null;
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return { status, desc: text(r.desc), location: text(r.location), ctime };
}

/**
 * How a status reads on screen. Ekart sends Title Case words ("Out for
 * Delivery") but sometimes SHOUTING_SNAKE; both become "Out for delivery".
 */
export function statusLabel(status: string): string {
  const words = status.trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ").toLowerCase();
  if (!words) return "";
  return words.replace(/\brto\b/g, "RTO").replace(/^./, c => c.toUpperCase());
}

/** Rough tone of a status for the timeline dot. */
export function statusTone(status: string): "good" | "bad" | "neutral" {
  const e = trackingEffect(status);
  if (e === "delivered") return "good";
  const s = status.toUpperCase();
  if (e === "cancelled" || e === "returning" || /LOST|DAMAGED|UNDELIVERED|NOT PICKED|NOT SERVICEABLE/.test(s)) return "bad";
  return "neutral";
}
