import { Truck, AlertTriangle, Store } from "lucide-react";
import { rupees } from "@/lib/format";
import type { ShippingQuoteResult, ShipmentQuote, ShipmentFailure } from "@/features/shipping/server";

const tnum = { fontVariantNumeric: "tabular-nums" as const };

/**
 * What the couriers charge us for this order, against what the customer paid.
 *
 * The margin line is the reason this card exists. The customer pays the Ekart
 * rate quoted at checkout (migration 067), but a parcel can fall back to the
 * flat rupees-49, ride a free-shipping coupon, or be quoted on a box estimate,
 * so what was charged and what Ekart bills can still drift apart.
 *
 * An order is quoted as one shipment PER SELLER (migration 064), because that
 * is what it physically is — two sellers means two boxes leaving two pincodes.
 * A single-seller order renders as one block and reads like a simple total; a
 * multi-seller one breaks the cost down by seller, because "why did this order
 * cost 240 to ship" is only answerable per consignment.
 */
/** A consignment's courier booking (migration 065), keyed by seller in the card's props. */
export type AdminBooking = {
  status: "creating" | "created" | "awb_assigned" | "pickup_scheduled";
  awb_code: string | null;
  courier_name: string | null;
  pickup_scheduled_date: string | null;
  label_url: string | null;
  last_error: string | null;
};

/**
 * A booking attempt that did not go through. `stage` "ekart": a claimed booking
 * Ekart refused (`error` is its reason) or one cancelled (`error` null).
 * "checks": stopped by our own checks before reaching Ekart (migration 088).
 */
export type AdminBookingAttempt = {
  stage: "ekart" | "checks";
  attempt: number | null;
  at: string;
  error: string | null;
};

/** A seller's parcel (migration 067): its own status and what the customer paid for it. */
export type AdminParcel = { status: string; delivery_fee: number; fee_source: string; seller_shipping_charge: number };

export function ShippingCostCard({
  result,
  bookings = {},
  parcels = {},
  attempts = {}
}: {
  result: ShippingQuoteResult;
  bookings?: Record<string, AdminBooking>;
  parcels?: Record<string, AdminParcel>;
  /** Past attempts per seller, newest first. */
  attempts?: Record<string, AdminBookingAttempt[]>;
}) {
  if (!result.ok) return <Shell>{orderLevelFailure(result.reason)}</Shell>;

  const { view } = result;
  const losing = view.margin < 0;
  const multi = view.shipments.length > 1;

  // Nothing quoted at all: report the shipments' own reason rather than a
  // cost of zero, which would read as free shipping.
  if (view.shipments.length > 0 && view.shipments.every(s => s.error)) {
    const dominant = view.shipments[0].error!;
    const missing = view.shipments.flatMap(s => s.missing ?? []);
    return <Shell>{failureNote(explainShipment(dominant, missing))}</Shell>;
  }

  return (
    <Shell>
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="font-display font-extrabold text-2xl text-ink-900" style={tnum}>
          {rupees(view.cost)}
        </span>
        <span className="text-[13px] text-ink-600">
          {multi ? `${view.shipments.length} shipments` : view.shipments[0]?.courier}
        </span>
      </div>

      {!view.complete && (
        <p className="text-[11px] text-warning-700 font-semibold mt-1">
          Partial — some shipments could not be quoted, so the real cost is higher.
        </p>
      )}

      <dl className="mt-3 space-y-1 text-[13px]">
        <Line label="Customer paid" value={view.charged === 0 ? "Free" : rupees(view.charged)} />
        <div className="flex justify-between items-baseline pt-1.5 mt-1.5 border-t border-ink-100">
          <dt className="font-semibold text-ink-700">{losing ? "Loss on delivery" : "Margin"}</dt>
          <dd className={`font-bold ${losing ? "text-danger-700" : "text-success-700"}`} style={tnum}>
            {losing ? `− ${rupees(Math.abs(view.margin))}` : rupees(view.margin)}
          </dd>
        </div>
      </dl>

      <div className="mt-3 pt-3 border-t border-ink-100 space-y-2.5">
        <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500">
          {multi ? "Shipments" : "Parcel"}
        </div>
        {view.shipments.map(s => (
          <ShipmentRow
            key={s.seller_id}
            shipment={s}
            showSeller={multi}
            booking={bookings[s.seller_id]}
            parcel={parcels[s.seller_id]}
            attempts={attempts[s.seller_id]}
          />
        ))}
      </div>

      {view.quoted_at && (
        <p className="text-[11px] text-ink-400 mt-2.5">
          Quoted {new Date(view.quoted_at).toLocaleDateString("en-IN")}
        </p>
      )}
    </Shell>
  );
}

/** One seller's consignment: where it leaves from, what it holds, what it costs. */
function ShipmentRow({
  shipment: s,
  showSeller,
  booking,
  parcel,
  attempts
}: {
  shipment: ShipmentQuote;
  showSeller: boolean;
  booking?: AdminBooking;
  parcel?: AdminParcel;
  attempts?: AdminBookingAttempt[];
}) {
  return (
    <div className="text-[12px]">
      {showSeller && (
        <div className="flex justify-between items-baseline gap-2">
          <span className="font-semibold text-ink-800 inline-flex items-center gap-1 min-w-0">
            <Store size={12} strokeWidth={1.75} className="text-ink-400 shrink-0" />
            <span className="truncate">{s.seller_name}</span>
          </span>
          {!s.error && (
            <span className="font-bold text-ink-800 shrink-0" style={tnum}>
              {rupees(s.cost)}
            </span>
          )}
        </div>
      )}

      {s.error ? (
        <p className="text-warning-700 font-semibold leading-snug">
          {explainShipment(s.error, s.missing ?? []).short}
        </p>
      ) : (
        <div className="text-ink-600 space-y-0.5">
          <div style={tnum}>
            {s.weight_kg} kg
            {s.dimensions
              ? ` · ${s.dimensions.length_cm} × ${s.dimensions.width_cm} × ${s.dimensions.height_cm} cm`
              : ""}
          </div>
          <div className="text-ink-500">
            {showSeller ? `${s.courier} · ` : ""}
            {s.pickup_pincode ? `from ${s.pickup_pincode}` : "origin unknown"}
            {s.etd ? ` · ${s.etd}` : ""}
          </div>
          {!s.exact && (
            <div className="text-[11px] text-ink-500">Box estimated from several items — rate is indicative.</div>
          )}
        </div>
      )}
      {parcel && (
        <div className="text-[11px] text-ink-500 mt-0.5">
          Parcel {parcel.status} · customer paid{" "}
          {parcel.delivery_fee > 0 ? rupees(parcel.delivery_fee) : "nothing"}
          {parcel.fee_source === "seller"
            ? ` · seller pays${parcel.seller_shipping_charge > 0 ? ` ${rupees(parcel.seller_shipping_charge)}` : ""}`
            : parcel.fee_source === "flat"
              ? " (flat, no rate at checkout)"
              : parcel.fee_source === "coupon"
                ? " (free-shipping coupon)"
                : ""}
        </div>
      )}
      <BookingLine booking={booking} />
      {attempts && attempts.length > 0 && <PastAttempts attempts={attempts} />}
    </div>
  );
}

/**
 * Earlier booking attempts that did not go through. Ekart's refusal is kept on
 * each one; the newest is shown outright because it is usually why the parcel
 * has not moved, and the rest fold away.
 */
function PastAttempts({ attempts }: { attempts: AdminBookingAttempt[] }) {
  const refused = attempts.filter(a => a.stage === "ekart" && a.error).length;
  const stopped = attempts.filter(a => a.stage === "checks").length;
  const failed = refused + stopped;
  const [latest, ...older] = attempts;
  const when = (iso: string) =>
    new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
  const line = (a: AdminBookingAttempt) => (
    <li key={`${a.stage}-${a.at}`} className="leading-snug">
      <span className="text-ink-500" style={tnum}>
        {a.attempt ? `#${a.attempt} · ` : ""}
        {when(a.at)}
      </span>{" "}
      {a.stage === "checks" && <span className="font-semibold text-ink-700">Not sent to Ekart: </span>}
      {a.error ? <span className="text-danger-700">{a.error}</span> : <span className="text-ink-600">Cancelled</span>}
    </li>
  );
  return (
    <div className="mt-1.5 text-[11px] bg-danger-50 border border-danger-100 rounded-md px-2.5 py-2">
      <div className="font-semibold text-danger-700">
        {failed === 0
          ? `${attempts.length} cancelled ${attempts.length === 1 ? "booking" : "bookings"}`
          : stopped === 0
            ? `Ekart refused ${refused} booking ${refused === 1 ? "attempt" : "attempts"}`
            : `${failed} booking ${failed === 1 ? "attempt" : "attempts"} failed${refused > 0 ? ` · ${refused} refused by Ekart` : ""}`}
      </div>
      <ul className="mt-1 space-y-0.5">{line(latest)}</ul>
      {older.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-ink-600 font-semibold">
            {older.length} earlier {older.length === 1 ? "attempt" : "attempts"}
          </summary>
          <ul className="mt-1 space-y-0.5">{older.map(line)}</ul>
        </details>
      )}
    </div>
  );
}

/** Whether the seller has booked this consignment yet, and with whom. */
function BookingLine({ booking }: { booking?: AdminBooking }) {
  if (!booking) return <div className="text-[11px] text-ink-400 mt-0.5">No courier booked yet</div>;
  const done = booking.status === "pickup_scheduled";
  return (
    <div className="mt-0.5 text-[11px] space-y-0.5">
      <div className={done ? "text-success-700 font-semibold" : "text-warning-700 font-semibold"}>
        {done ? "Pickup booked" : "Booking not finished"}
        {booking.courier_name ? ` · ${booking.courier_name}` : ""}
        {booking.awb_code ? ` · Ekart ${booking.awb_code}` : ""}
        {booking.pickup_scheduled_date ? ` · ${booking.pickup_scheduled_date}` : ""}
      </div>
      {booking.last_error && <div className="text-danger-700 leading-snug">{booking.last_error}</div>}
      {booking.label_url && (
        <a href={booking.label_url} target="_blank" rel="noopener noreferrer" className="font-semibold text-orange-600 hover:text-orange-700">
          Courier label
        </a>
      )}
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-white border border-ink-200 rounded-xl p-5">
      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 mb-3 flex items-center gap-1.5">
        <Truck size={13} strokeWidth={1.75} className="text-ink-400" /> Shipping cost
      </div>
      {children}
    </div>
  );
}

function failureNote({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex items-start gap-2">
      <AlertTriangle size={15} strokeWidth={1.75} className="text-warning-700 shrink-0 mt-0.5" />
      <div>
        <p className="text-[13px] font-semibold text-ink-800">{title}</p>
        <p className="text-[12px] text-ink-600 mt-0.5 leading-snug">{detail}</p>
      </div>
    </div>
  );
}

function orderLevelFailure(reason: "not_found" | "no_address") {
  return failureNote(
    reason === "no_address"
      ? { title: "No delivery pincode", detail: "This order has no usable pincode to quote against." }
      : { title: "Order not found", detail: "The order could not be read." }
  );
}

/**
 * Every failure names what to DO about it, because each has a different fix:
 * set credentials, set package sizes on the named products, or give the seller
 * a pickup address.
 */
function explainShipment(
  reason: ShipmentFailure,
  missing: string[]
): { title: string; detail: string; short: string } {
  switch (reason) {
    case "not_configured":
      return {
        title: "Ekart is not connected",
        detail: "Set EKART_CLIENT_ID, EKART_USERNAME and EKART_PASSWORD (the Ekart Elite API credentials).",
        short: "Ekart not connected"
      };
    case "package_not_stated": {
      const named =
        missing.length > 0
          ? `${missing.slice(0, 3).join(", ")}${missing.length > 3 ? ` and ${missing.length - 3} more` : ""}`
          : "some items";
      return {
        title: "No package size on some items",
        detail: `A rate needs weight and dimensions. Missing on: ${named}.`,
        short: `No package size on ${named}`
      };
    }
    case "no_pickup_location":
      return {
        title: "Seller has no pickup address",
        detail:
          "This seller has no pickup pincode, so there is no origin to quote from. Set it under Sellers → All sellers → Pickup.",
        short: "Seller has no pickup pincode"
      };
    case "not_serviceable":
      return {
        title: "No courier serves this route",
        detail: "Ekart does not deliver between this seller's pincode and the delivery address.",
        short: "No courier for this route"
      };
    case "invalid_pincode":
      return {
        title: "Unusable pincode",
        detail: "Either the delivery address or the seller's pickup pincode is not a valid PIN.",
        short: "Invalid pincode"
      };
    default:
      return {
        title: "Rate lookup failed",
        detail: "Ekart did not answer. The quote can be retried later.",
        short: "Rate lookup failed"
      };
  }
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-ink-600">{label}</dt>
      <dd className="text-ink-700" style={tnum}>
        {value}
      </dd>
    </div>
  );
}
