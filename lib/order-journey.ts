/**
 * A parcel's delivery journey as four steps — Ordered → Shipped → Out for
 * delivery → Delivered — each with a date, the way shopping apps show an
 * order: done steps carry the day they happened, the ones still ahead carry
 * the expected day. Built once here and sent to both the website and the app
 * (`parcels[].journey`), so the two can never tell a different story.
 *
 * Pure: it only reads what the order page already loaded.
 */
import { trackingEffect } from "./shipment-tracking";

export type JourneyStepKey = "ordered" | "shipped" | "out_for_delivery" | "delivered";

export type JourneyStep = {
  key: JourneyStepKey;
  label: string;
  /** When it happened, or — when `done` is false — when it is expected (may be null). */
  at: string | null;
  done: boolean;
};

export type ParcelJourney = {
  state: "active" | "delivered" | "cancelled";
  /** "Order placed", "Shipped", "Out for delivery", "Delivered", … */
  headline: string;
  /** "Delivery by …": Ekart's date once booked, else the date promised at checkout. */
  expected_at: string | null;
  delivered_at: string | null;
  steps: JourneyStep[];
  /** Index of the last done step; the truck sits just past it. */
  current: number;
  /** The bubble over the truck ("Shipping soon", "In transit"); null once delivered. */
  note: string | null;
};

export type JourneyInput = {
  /** The parcel's status (placed, confirmed, packed, shipped, delivered, cancelled, pending_payment). */
  status: string;
  placedAt: string | null;
  deliveredAt: string | null;
  /** Ekart's expected delivery for the booked parcel. */
  etd: string | null;
  /** The order's promised date (orders.estimated_delivery_at). */
  promisedAt: string | null;
  /** Courier updates, newest first (features/shipping/tracking.ts). */
  events: Array<{ status: string; label: string; at: string; source: "ekart" | "app" }>;
};

const norm = (s: string) => s.trim().toUpperCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
const isOutForDelivery = (s: string) => /\bOUT FOR DELIVERY\b/.test(norm(s)) && trackingEffect(s) !== "returning";

/** The journey for one parcel, or null where there is nothing to track yet (unpaid). */
export function buildJourney(p: JourneyInput): ParcelJourney | null {
  if (p.status === "pending_payment") return null;

  // Oldest first, courier updates only: the first scan of each kind dates the step.
  const courier = p.events.filter(e => e.source === "ekart").slice().reverse();
  const firstShipped = courier.find(e => trackingEffect(e.status) === "shipped" && !isOutForDelivery(e.status));
  const firstOfd = courier.find(e => isOutForDelivery(e.status));
  const deliveredEvent = courier.find(e => trackingEffect(e.status) === "delivered");

  const delivered = p.status === "delivered" || !!deliveredEvent;
  const outForDelivery = delivered || !!firstOfd;
  const shipped = outForDelivery || p.status === "shipped" || !!firstShipped;

  const deliveredAt = p.deliveredAt ?? deliveredEvent?.at ?? null;
  const expected = delivered ? null : p.etd ?? p.promisedAt;

  const steps: JourneyStep[] = [
    { key: "ordered", label: "Ordered", at: p.placedAt, done: true },
    { key: "shipped", label: "Shipped", at: firstShipped?.at ?? null, done: shipped },
    { key: "out_for_delivery", label: "Out for delivery", at: firstOfd?.at ?? (outForDelivery ? null : expected), done: outForDelivery },
    { key: "delivered", label: "Delivered", at: delivered ? deliveredAt : expected, done: delivered }
  ];
  const current = steps.reduce((last, s, i) => (s.done ? i : last), 0);

  if (p.status === "cancelled") {
    return {
      state: "cancelled",
      headline: "Cancelled",
      expected_at: null,
      delivered_at: null,
      steps: steps.map((s, i) => (i === 0 ? s : { ...s, at: null, done: false })),
      current: 0,
      note: null
    };
  }

  // The newest courier word, for the bubble while it is on the road.
  const latest = courier.length > 0 ? courier[courier.length - 1] : null;
  const headline = delivered
    ? "Delivered"
    : outForDelivery
      ? "Out for delivery"
      : shipped
        ? "Shipped"
        : p.status === "packed"
          ? "Packed"
          : p.status === "confirmed"
            ? "Confirmed"
            : "Order placed";
  const note = delivered
    ? null
    : outForDelivery
      ? "Arriving today"
      : shipped
        ? latest && trackingEffect(latest.status) === "shipped" ? latest.label : "On the way"
        : p.status === "packed"
          ? "Ready for pickup"
          : p.status === "confirmed"
            ? "Shipping soon"
            : "Waiting for seller";

  return {
    state: delivered ? "delivered" : "active",
    headline,
    expected_at: expected,
    delivered_at: delivered ? deliveredAt : null,
    steps,
    current,
    note
  };
}

/** Days a seller has to hand the parcel to the courier, on top of transit, for the date promised at checkout. */
export const DISPATCH_DAYS = 1;

/** The promised delivery date for an order placed now, from the courier's transit days. */
export function promisedDeliveryAt(transitDays: number | null, from: Date = new Date()): string | null {
  if (transitDays == null || !Number.isFinite(transitDays) || transitDays <= 0) return null;
  const d = new Date(from.getTime() + (Math.ceil(transitDays) + DISPATCH_DAYS) * 86400000);
  return d.toISOString();
}
