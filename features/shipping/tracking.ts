import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { trackShipment } from "@/lib/ekart";
import { isBackWithSeller, statusLabel, statusTone, trackingEffect, trackingUrl, type TrackEvent } from "@/lib/shipment-tracking";
import { notifyParcelStatus, notifyTrackingEvent } from "@/features/notifications/order-push";

/**
 * Courier tracking → parcel status (migration 067) and history (069), from Ekart.
 *
 * Ekart pushes every status change to /api/courier/ekart (the `track_updated`
 * webhook); a daily sync, and any order page opened on stale tracking, ask
 * Ekart directly in case a push was lost. Either way the update lands here,
 * keyed by the Ekart tracking id. Every update is kept (shipment_events), so
 * customer, seller and admin all see the same timeline. A parcel only ever
 * moves forward: a late or repeated "In Transit" must not undo a delivery.
 *
 * Service-role client: callers are the authenticated webhook, the cron, and
 * server pages that have already checked the viewer may see this order.
 */

export type TrackingUpdate = {
  /** Ekart tracking id (order_shipments.awb_code). */
  trackingId: string;
  status: string | null;
  /** Expected delivery, as Ekart gives it (epoch ms). */
  edd?: number | null;
  /** The update itself and/or earlier ones (track.details[]), to keep as history. */
  events?: TrackEvent[];
};

export type TrackingOutcome = {
  matched: boolean;
  moved: "shipped" | "delivered" | null;
  cancelled: boolean;
  /** An unpaid COD parcel came back to the seller and was cancelled (RTO). */
  returned?: boolean;
};

const BEFORE_SHIPPED = ["placed", "confirmed", "packed"];
const BEFORE_DELIVERED = ["placed", "confirmed", "packed", "shipped"];

/**
 * audit_logs.actor_user_id for something no person did (the webhook, the cron).
 * Same nil-uuid marker as the GSTR-8 cron (gstr8Auto.ts).
 */
const SYSTEM_ACTOR = "00000000-0000-0000-0000-000000000000";

type ShipmentRef = { id: string; order_id: string; seller_id: string };

/** Keep tracking updates, once each (unique on shipment, status, time). */
async function recordEvents(ref: ShipmentRef, events: TrackEvent[], source: "ekart" | "app"): Promise<void> {
  const seen = new Set<string>();
  const rows = events
    .filter(e => {
      const k = `${e.status}|${e.ctime}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map(e => ({
      shipment_id: ref.id,
      order_id: ref.order_id,
      seller_id: ref.seller_id,
      status: e.status,
      description: e.desc,
      location: e.location,
      event_at: new Date(e.ctime).toISOString(),
      source
    }));
  if (rows.length === 0) return;
  const { error } = await supabaseAdmin()
    .from("shipment_events")
    .upsert(rows, { onConflict: "shipment_id,status,event_at", ignoreDuplicates: true });
  if (error) console.error("shipment_events_write_failed", { shipment: ref.id, error: error.message });
}

/** Our own milestone on a booking (booked, cancelled), so the timeline starts where the seller acted. */
export async function recordAppEvent(ref: ShipmentRef, status: string, desc: string): Promise<void> {
  await recordEvents(ref, [{ status, desc, location: null, ctime: Date.now() }], "app");
}

export async function applyTracking(update: TrackingUpdate): Promise<TrackingOutcome> {
  const sb = supabaseAdmin();
  const id = update.trackingId.trim();
  const none: TrackingOutcome = { matched: false, moved: null, cancelled: false };
  if (!id) return none;

  const { data: row } = await sb
    .from("order_shipments")
    .select("id, order_id, seller_id, status")
    .eq("awb_code", id)
    .neq("status", "cancelled")
    .maybeSingle();
  const shipment = row as { id: string; order_id: string; seller_id: string; status: string } | null;
  if (!shipment) return none;

  await recordEvents(shipment, update.events ?? [], "ekart");

  // The newest update Ekart has sent is the status to show — pushes can arrive
  // out of order, so it is read back rather than taken from this one.
  const { data: newest } = await sb
    .from("shipment_events")
    .select("status")
    .eq("shipment_id", shipment.id)
    .eq("source", "ekart")
    .order("event_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const latestStatus = (newest as { status: string } | null)?.status ?? update.status;

  const now = new Date().toISOString();
  const etd = update.edd && update.edd > 0 ? new Date(update.edd).toISOString() : null;
  await sb
    .from("order_shipments")
    .update({ tracking_status: latestStatus, tracking_updated_at: now, ...(etd ? { etd } : {}), updated_at: now })
    .eq("id", shipment.id);

  // Out for delivery / failed attempts are not status changes, but worth a push.
  if (update.status) notifyTrackingEvent(shipment.order_id, shipment.seller_id, update.status);

  const effect = trackingEffect(update.status);

  if (effect === "shipped" || effect === "delivered") {
    const allowed = effect === "shipped" ? BEFORE_SHIPPED : BEFORE_DELIVERED;
    // The roll-up trigger moves the order once every parcel has.
    const { data: moved } = await sb
      .from("order_consignments")
      .update({ status: effect })
      .eq("order_id", shipment.order_id)
      .eq("seller_id", shipment.seller_id)
      .in("status", allowed)
      .select("status");
    const didMove = !!moved && moved.length > 0;
    if (didMove) notifyParcelStatus(shipment.order_id, shipment.seller_id, effect);
    return { matched: true, moved: didMove ? effect : null, cancelled: false };
  }

  // Back with the seller (RTO Delivered). A return otherwise waits for a person,
  // because it may need a refund — but an unpaid cash-on-delivery parcel has
  // nothing to refund, so it is closed here: cancelled, never delivered, so no
  // settlement, no COD, nothing in GSTR-8. A paid one stays for an admin (it
  // shows under "Returning to seller" on /admin/orders).
  if (isBackWithSeller(latestStatus) || isBackWithSeller(update.status)) {
    const { data: order } = await sb
      .from("orders")
      .select("payment_method, payment_status")
      .eq("id", shipment.order_id)
      .maybeSingle();
    const o = order as { payment_method: string | null; payment_status: string | null } | null;
    if (o?.payment_method === "cod" && o.payment_status !== "paid") {
      const { data: closed } = await sb
        .from("order_consignments")
        .update({ status: "cancelled" })
        .eq("order_id", shipment.order_id)
        .eq("seller_id", shipment.seller_id)
        .in("status", BEFORE_DELIVERED)
        .select("status");
      if (closed && closed.length > 0) {
        await recordAppEvent(
          shipment,
          "Cancelled",
          "Returned to the seller undelivered. Cash on delivery was never collected, so the parcel is cancelled."
        );
        const { error: auditErr } = await sb.from("audit_logs").insert({
          actor_user_id: SYSTEM_ACTOR,
          entity_type: "order",
          entity_id: shipment.order_id,
          action: "rto_auto_cancel",
          payload: { seller_id: shipment.seller_id, tracking_id: id, status: latestStatus, source: "ekart" }
        });
        if (auditErr) console.error("rto_auto_cancel_audit_failed", { order: shipment.order_id, error: auditErr.message });
        return { matched: true, moved: null, cancelled: false, returned: true };
      }
    }
    return { matched: true, moved: null, cancelled: false };
  }

  if (effect === "cancelled") {
    // Cancelled on Ekart's side (the portal, or the courier) before pickup: the
    // booking is gone, so the seller must be able to book again.
    const { data: current } = await sb
      .from("order_consignments")
      .select("status")
      .eq("order_id", shipment.order_id)
      .eq("seller_id", shipment.seller_id)
      .maybeSingle();
    const status = (current as { status: string } | null)?.status;
    if (status && BEFORE_SHIPPED.includes(status)) {
      await sb
        .from("order_shipments")
        .update({ status: "cancelled", cancelled_at: now, last_error: "Cancelled on Ekart.", updated_at: now })
        .eq("id", shipment.id);
      // Back to "Ready to ship": the seller can book again.
      await sb
        .from("order_consignments")
        .update({ status: "confirmed" })
        .eq("order_id", shipment.order_id)
        .eq("seller_id", shipment.seller_id)
        .eq("status", "packed");
      return { matched: true, moved: null, cancelled: true };
    }
  }

  return { matched: true, moved: null, cancelled: false };
}

/**
 * Ask Ekart about every booked parcel not yet delivered. The safety net behind
 * the webhook; bounded so one run cannot run away with the quota.
 */
export async function syncOpenShipments(limit = 100): Promise<{ checked: number; moved: number; failed: number }> {
  const sb = supabaseAdmin();
  const { data } = await sb
    .from("order_shipments")
    .select("awb_code, order_id, seller_id")
    .eq("provider", "ekart")
    .in("status", ["awb_assigned", "pickup_scheduled"])
    .not("awb_code", "is", null)
    .order("tracking_updated_at", { ascending: true, nullsFirst: true })
    .limit(limit * 2);
  const rows = (data ?? []) as Array<{ awb_code: string; order_id: string; seller_id: string }>;
  if (rows.length === 0) return { checked: 0, moved: 0, failed: 0 };

  // Skip parcels that are already delivered or cancelled.
  const { data: parcels } = await sb
    .from("order_consignments")
    .select("order_id, seller_id, status")
    .in("order_id", [...new Set(rows.map(r => r.order_id))]);
  const done = new Set(
    ((parcels ?? []) as Array<{ order_id: string; seller_id: string; status: string }>)
      .filter(p => p.status === "delivered" || p.status === "cancelled")
      .map(p => `${p.order_id}|${p.seller_id}`)
  );
  const open = rows.filter(r => !done.has(`${r.order_id}|${r.seller_id}`)).slice(0, limit);

  let moved = 0;
  let failed = 0;
  for (const r of open) {
    const t = await trackShipment(r.awb_code);
    if (!t.ok) {
      failed++;
      continue;
    }
    const outcome = await applyTracking({ trackingId: r.awb_code, status: t.data.status, edd: t.data.edd, events: t.data.events });
    if (outcome.moved) moved++;
  }
  return { checked: open.length, moved, failed };
}

// --- reading it back ------------------------------------------------------------

/** How often an order page may ask Ekart itself, when pushes seem to have stopped. */
const STALE_AFTER_MS = 15 * 60 * 1000;
const REFRESH_TIMEOUT_MS = 3000;

export type TimelineEvent = {
  status: string;
  /** "Out for delivery" — how the status reads on screen. */
  label: string;
  description: string | null;
  location: string | null;
  at: string;
  tone: "good" | "bad" | "neutral";
  source: "ekart" | "app";
};

export type ParcelTracking = {
  shipment_id: string;
  seller_id: string;
  /** Ekart tracking id. */
  tracking_id: string | null;
  courier_name: string | null;
  booking_status: string;
  tracking_status: string | null;
  tracking_updated_at: string | null;
  etd: string | null;
  tracking_url: string | null;
  label_url: string | null;
  /** Newest first. */
  events: TimelineEvent[];
};

/**
 * Each parcel's live booking with its full timeline, for one order (and, for a
 * seller, only their own parcel). The CALLER must already have checked that
 * the viewer may see this order.
 *
 * With `refresh`, parcels whose tracking is older than 15 minutes are asked
 * about first — bounded by a short timeout, so a slow Ekart only means the
 * page shows what was already stored.
 */
export async function getOrderTracking(
  orderId: string,
  opts: { sellerId?: string; refresh?: boolean } = {}
): Promise<ParcelTracking[]> {
  const sb = supabaseAdmin();
  const load = async () => {
    let q = sb
      .from("order_shipments")
      .select("id, seller_id, provider, status, awb_code, courier_name, tracking_status, tracking_updated_at, etd, label_url, created_at")
      .eq("order_id", orderId)
      .neq("status", "cancelled")
      .order("created_at", { ascending: false });
    if (opts.sellerId) q = q.eq("seller_id", opts.sellerId);
    const { data } = await q;
    return (data ?? []) as Array<{
      id: string;
      seller_id: string;
      provider: string;
      status: string;
      awb_code: string | null;
      courier_name: string | null;
      tracking_status: string | null;
      tracking_updated_at: string | null;
      etd: string | null;
      label_url: string | null;
      created_at: string;
    }>;
  };

  let shipments = await load();
  if (opts.refresh) {
    const stale = shipments.filter(
      s =>
        s.provider === "ekart" &&
        s.awb_code &&
        s.status === "pickup_scheduled" &&
        (!s.tracking_updated_at || Date.now() - Date.parse(s.tracking_updated_at) > STALE_AFTER_MS)
    );
    if (stale.length > 0) {
      await Promise.race([
        Promise.all(stale.slice(0, 5).map(s => refreshOne(s.awb_code!))),
        new Promise(resolve => setTimeout(resolve, REFRESH_TIMEOUT_MS))
      ]);
      shipments = await load();
    }
  }
  if (shipments.length === 0) return [];

  const { data: rows } = await sb
    .from("shipment_events")
    .select("shipment_id, status, description, location, event_at, source")
    .in(
      "shipment_id",
      shipments.map(s => s.id)
    )
    .order("event_at", { ascending: false })
    .order("id", { ascending: false });
  const events = (rows ?? []) as Array<{
    shipment_id: string;
    status: string;
    description: string | null;
    location: string | null;
    event_at: string;
    source: "ekart" | "app";
  }>;

  // One live booking per seller (the newest), as everywhere else.
  const bySeller = new Map<string, (typeof shipments)[number]>();
  for (const s of shipments) if (!bySeller.has(s.seller_id)) bySeller.set(s.seller_id, s);

  return [...bySeller.values()].map(s => ({
    shipment_id: s.id,
    seller_id: s.seller_id,
    tracking_id: s.awb_code,
    courier_name: s.courier_name,
    booking_status: s.status,
    tracking_status: s.tracking_status,
    tracking_updated_at: s.tracking_updated_at,
    etd: s.etd,
    tracking_url: s.provider === "ekart" && s.awb_code ? trackingUrl(s.awb_code) : null,
    label_url: s.label_url,
    events: events
      .filter(e => e.shipment_id === s.id)
      .map(e => ({
        status: e.status,
        label: statusLabel(e.status),
        description: e.description,
        location: e.location,
        at: e.event_at,
        tone: statusTone(e.status),
        source: e.source
      }))
  }));
}

async function refreshOne(trackingId: string): Promise<void> {
  try {
    const t = await trackShipment(trackingId);
    if (!t.ok) return;
    await applyTracking({ trackingId, status: t.data.status, edd: t.data.edd, events: t.data.events });
  } catch (e) {
    console.error("tracking_refresh_failed", { trackingId, error: e instanceof Error ? e.message : e });
  }
}

// --- returns waiting on a person --------------------------------------------------

export type ReturningParcel = {
  order_id: string;
  order_no: string;
  seller_name: string;
  tracking_id: string;
  /** Ekart's latest words: "RTO Requested", "RTO In Transit", "RTO Delivered", … */
  tracking_status: string;
  tracking_updated_at: string | null;
  payment_method: string | null;
  payment_status: string | null;
  /** True: Ekart has handed it back to the seller. */
  back_with_seller: boolean;
  /** Unpaid COD closes itself once back with the seller; anything paid needs a refund decision. */
  closes_itself: boolean;
};

/**
 * Parcels Ekart is sending back to the seller (RTO) that are still open here.
 *
 * Returns are deliberately not settled automatically, except an unpaid COD
 * parcel once it is back (see applyTracking) — so without this list a paid
 * parcel coming back would sit at "Shipped" with nobody told. /admin/orders
 * shows it above the order table.
 */
export async function listReturningParcels(): Promise<ReturningParcel[]> {
  const sb = supabaseAdmin();
  const { data: shipments, error } = await sb
    .from("order_shipments")
    .select("order_id, seller_id, awb_code, tracking_status, tracking_updated_at")
    .eq("provider", "ekart")
    .neq("status", "cancelled")
    .not("awb_code", "is", null)
    .not("tracking_status", "is", null);
  if (error) throw error;
  const rto = ((shipments ?? []) as Array<{
    order_id: string;
    seller_id: string;
    awb_code: string;
    tracking_status: string;
    tracking_updated_at: string | null;
  }>).filter(s => trackingEffect(s.tracking_status) === "returning");
  if (rto.length === 0) return [];

  const orderIds = [...new Set(rto.map(s => s.order_id))];
  const sellerIds = [...new Set(rto.map(s => s.seller_id))];
  const [{ data: parcels }, { data: orders }, { data: sellers }] = await Promise.all([
    sb.from("order_consignments").select("order_id, seller_id, status").in("order_id", orderIds),
    sb.from("orders").select("id, order_no, payment_method, payment_status").in("id", orderIds),
    sb.from("sellers").select("user_id, business_name").in("user_id", sellerIds)
  ]);
  const open = new Set(
    ((parcels ?? []) as Array<{ order_id: string; seller_id: string; status: string }>)
      .filter(p => p.status !== "delivered" && p.status !== "cancelled")
      .map(p => `${p.order_id}|${p.seller_id}`)
  );
  const orderById = new Map(
    ((orders ?? []) as Array<{ id: string; order_no: string; payment_method: string | null; payment_status: string | null }>).map(o => [o.id, o])
  );
  const sellerName = new Map(((sellers ?? []) as Array<{ user_id: string; business_name: string }>).map(s => [s.user_id, s.business_name]));

  return rto
    .filter(s => open.has(`${s.order_id}|${s.seller_id}`))
    .map(s => {
      const o = orderById.get(s.order_id);
      return {
        order_id: s.order_id,
        order_no: o?.order_no ?? s.order_id,
        seller_name: sellerName.get(s.seller_id) ?? "Seller",
        tracking_id: s.awb_code,
        tracking_status: s.tracking_status,
        tracking_updated_at: s.tracking_updated_at,
        payment_method: o?.payment_method ?? null,
        payment_status: o?.payment_status ?? null,
        back_with_seller: isBackWithSeller(s.tracking_status),
        closes_itself: o?.payment_method === "cod" && o?.payment_status !== "paid"
      };
    })
    .sort((a, b) => (b.tracking_updated_at ?? "").localeCompare(a.tracking_updated_at ?? ""));
}
