"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, PackageCheck, Printer, Truck } from "lucide-react";
import { rupees } from "@/lib/format";
import type { SellerOrderStatus } from "../types";

const tnum = { fontVariantNumeric: "tabular-nums" as const };

export type BookingView = {
  status: "creating" | "created" | "awb_assigned" | "pickup_scheduled";
  awb_code: string | null;
  courier_name: string | null;
  pickup_scheduled_date: string | null;
  label_url: string | null;
  last_error: string | null;
  payment_mode: "COD" | "Prepaid";
  collectable_amount: number;
};

/**
 * "Ready to ship": book Ekart for THIS seller's consignment, from their own
 * pickup address. Booking marks the parcel packed; from then on Ekart's
 * tracking, not the seller, moves it to shipped and delivered.
 *
 * Booking is resumable (features/shipping/booking.ts): when a step fails the
 * card shows Ekart's reason and the same button carries on from where it
 * stopped, so a retry never books a second courier.
 */
export function ShipmentBookingCard({
  orderId,
  orderStatus,
  booking,
  configured,
  suspended,
  ewayBill,
  warehouses = []
}: {
  orderId: string;
  orderStatus: SellerOrderStatus;
  booking: BookingView | null;
  configured: boolean;
  suspended: boolean;
  /**
   * The seller's warehouses (migration 109). With more than one, the seller
   * chooses where this parcel leaves from; the main one is pre-selected.
   */
  warehouses?: { id: string; label: string; city: string; pincode: string; is_default: boolean }[];
  /**
   * Goods over ₹50,000 need an e-way bill to move (rule 138). The seller makes
   * it out on the e-way bill portal against their invoice number, then gives
   * its number here; it travels to Ekart with the booking (migration 106).
   */
  ewayBill?: { required: boolean; goodsValue: number; invoiceNo: string | null; number: string | null };
}) {
  const router = useRouter();
  const [pending, setPending] = useState<"book" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [ewbn, setEwbn] = useState(ewayBill?.number ?? "");
  const [shipFrom, setShipFrom] = useState(warehouses.find(w => w.is_default)?.id ?? warehouses[0]?.id ?? "");

  const collected = orderStatus === "shipped" || orderStatus === "delivered";
  const ewbDigits = ewbn.replace(/[\s-]/g, "");
  const ewbMissing = !!ewayBill?.required && !/^\d{12}$/.test(ewbDigits);

  async function call(method: "POST" | "DELETE") {
    setPending(method === "POST" ? "book" : "cancel");
    setError(null);
    // Only a warehouse other than the main one is sent: no choice made means
    // the main warehouse, exactly as before warehouses existed.
    const chosen = warehouses.find(w => w.id === shipFrom);
    const payload = {
      ...(ewbDigits ? { ewbn: ewbDigits } : {}),
      ...(chosen && !chosen.is_default ? { warehouse_id: chosen.id } : {})
    };
    const res = await fetch(`/api/seller/orders/${orderId}/shipment`, {
      method,
      ...(method === "POST" && Object.keys(payload).length > 0
        ? { headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }
        : {})
    });
    const data = await res.json().catch(() => ({ ok: false }));
    setPending(null);
    setConfirmCancel(false);
    if (!data.ok) setError(data.message ?? "Something went wrong. Try again.");
    router.refresh();
  }

  if (!configured && !booking) {
    return (
      <Shell>
        <p className="text-[13px] text-ink-500">Courier booking isn&apos;t set up yet.</p>
      </Shell>
    );
  }

  if (!booking) {
    const canBook = orderStatus === "confirmed" || orderStatus === "packed";
    return (
      <Shell>
        {canBook ? (
          <>
            <p className="text-[13px] text-ink-600 leading-snug">
              Packed and ready? Ekart will collect it from {warehouses.length > 1 ? "the warehouse you choose" : "your pickup address"}.
              You&apos;ll get the tracking number and the label to stick on the box, and the order tracks itself from here.
            </p>
            {warehouses.length > 1 && (
              <div className="mt-3">
                <label htmlFor="ship-from" className="block text-[12px] font-bold text-ink-600 mb-1">
                  Ship from
                </label>
                <select
                  id="ship-from"
                  value={shipFrom}
                  onChange={e => setShipFrom(e.target.value)}
                  className="h-10 w-full rounded-md border border-ink-200 bg-white px-3 text-sm"
                >
                  {warehouses.map(w => (
                    <option key={w.id} value={w.id}>
                      {w.label} — {w.city} {w.pincode}
                      {w.is_default ? " (main)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {ewayBill?.required && (
              <div className="mt-3 rounded-md bg-warning-50 p-3">
                <label htmlFor="ewbn" className="block text-[12px] font-bold text-warning-700">
                  E-way bill number
                </label>
                <p className="mt-0.5 text-[12px] text-ink-700 leading-snug">
                  This parcel is worth {rupees(ewayBill.goodsValue)}, so it needs an e-way bill. Create one at
                  ewaybillgst.gov.in
                  {ewayBill.invoiceNo ? (
                    <>
                      {" "}against invoice <span className="font-mono font-semibold">{ewayBill.invoiceNo}</span>
                    </>
                  ) : null}
                  , then enter its 12-digit number.
                </p>
                <input
                  id="ewbn"
                  inputMode="numeric"
                  autoComplete="off"
                  value={ewbn}
                  onChange={e => setEwbn(e.target.value)}
                  placeholder="12 digits"
                  className="mt-2 h-10 w-full rounded-md border border-ink-200 bg-white px-3 font-mono text-sm"
                  style={tnum}
                />
              </div>
            )}
            <button
              type="button"
              disabled={suspended || pending !== null || ewbMissing}
              onClick={() => call("POST")}
              className="mt-3 h-11 w-full px-4 inline-flex items-center justify-center gap-1.5 rounded-md bg-orange-500 text-white text-sm font-bold shadow-orange disabled:opacity-50 disabled:cursor-not-allowed hover:bg-orange-600"
            >
              <Truck size={16} strokeWidth={1.75} />
              {pending === "book" ? "Booking Ekart pickup…" : "Ready to ship"}
            </button>
          </>
        ) : (
          <p className="text-[13px] text-ink-500">
            {orderStatus === "placed"
              ? "Accept the order first. Then, once it is packed, press “Ready to ship”."
              : "No courier was booked for this order through Tweekart."}
          </p>
        )}
        {error && <ErrorLine text={error} />}
      </Shell>
    );
  }

  const done = booking.status === "pickup_scheduled";
  // A 'creating' booking is retryable too: the server tells a live one apart
  // from one whose request died, and only resumes the latter.
  const stuck = !done;

  return (
    <Shell>
      {done ? (
        <div className="flex items-center gap-1.5 text-[13px] font-semibold text-success-700">
          <PackageCheck size={15} strokeWidth={1.75} /> Pickup booked
        </div>
      ) : booking.status === "creating" ? (
        <p className="text-[13px] text-ink-600">Booking in progress…</p>
      ) : (
        <p className="text-[13px] font-semibold text-warning-700">Booking not finished</p>
      )}

      <dl className="mt-3 space-y-1 text-[12px]">
        {booking.courier_name && <Line label="Courier" value={booking.courier_name} />}
        {booking.awb_code && <Line label="Tracking ID" value={booking.awb_code} mono />}
        {booking.pickup_scheduled_date && <Line label="Pickup" value={booking.pickup_scheduled_date} />}
        <Line
          label={booking.payment_mode === "COD" ? "Courier collects" : "Payment"}
          value={booking.payment_mode === "COD" ? rupees(booking.collectable_amount) : "Prepaid"}
        />
      </dl>

      {booking.last_error && <ErrorLine text={booking.last_error} />}

      {booking.label_url ? (
        <a
          href={booking.label_url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 h-11 w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-orange-500 text-white text-sm font-bold shadow-orange hover:bg-orange-600"
        >
          <Printer size={16} strokeWidth={1.75} /> Print Ekart label
        </a>
      ) : (
        (stuck || done) && (
          <button
            type="button"
            disabled={suspended || pending !== null}
            onClick={() => call("POST")}
            className="mt-3 h-11 w-full inline-flex items-center justify-center rounded-md bg-orange-500 text-white text-sm font-bold shadow-orange disabled:opacity-50 disabled:cursor-not-allowed hover:bg-orange-600"
          >
            {pending === "book" ? "Retrying…" : done ? "Get courier label" : "Retry booking"}
          </button>
        )
      )}

      {!collected &&
        (confirmCancel ? (
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={pending !== null}
              onClick={() => call("DELETE")}
              className="flex-1 h-10 rounded-md border border-danger-500 text-danger-700 text-[13px] font-bold disabled:opacity-50 hover:bg-danger-50"
            >
              {pending === "cancel" ? "Cancelling…" : "Yes, cancel pickup"}
            </button>
            <button
              type="button"
              onClick={() => setConfirmCancel(false)}
              className="flex-1 h-10 rounded-md border border-ink-200 text-[13px] font-semibold text-ink-700 hover:bg-ink-100"
            >
              Keep it
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={suspended || pending !== null}
            onClick={() => setConfirmCancel(true)}
            className="mt-2 h-10 w-full rounded-md border border-ink-200 text-[13px] font-semibold text-ink-700 disabled:opacity-50 hover:bg-ink-100"
          >
            Cancel pickup
          </button>
        ))}

      {/* A failed step is already on screen as last_error after the refresh. */}
      {error && error !== booking.last_error && <ErrorLine text={error} />}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-white border border-ink-200 rounded-xl p-5">
      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 mb-3 flex items-center gap-1.5">
        <Truck size={13} strokeWidth={1.75} className="text-ink-400" /> Ekart pickup
      </div>
      {children}
    </div>
  );
}

function ErrorLine({ text }: { text: string }) {
  return (
    <p className="mt-2.5 flex items-start gap-1.5 text-[12px] font-semibold text-danger-700 leading-snug">
      <AlertTriangle size={13} strokeWidth={2} className="shrink-0 mt-0.5" />
      <span>{text}</span>
    </p>
  );
}

function Line({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-ink-500 shrink-0">{label}</dt>
      <dd className={`text-ink-700 text-right ${mono ? "font-mono" : ""}`} style={tnum}>
        {value}
      </dd>
    </div>
  );
}
