import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Mail, MapPin, Phone, Store } from "lucide-react";
import { getAdminOrderDetail } from "@/features/admin/server";
import { getOrderShippingQuote } from "@/features/shipping/server";
import {
  ShippingCostCard,
  type AdminBooking,
  type AdminBookingAttempt,
  type AdminParcel
} from "@/features/admin/components/ShippingCostCard";
import { listBookingFailures, listLiveShipments, listPastShipments } from "@/features/shipping/booking";
import { listConsignments } from "@/features/shipping/consignments";
import { getOrderTracking } from "@/features/shipping/tracking";
import { TrackingTimeline } from "@/features/shipping/components/TrackingTimeline";
import { rupees, variantSummary } from "@/lib/format";

export const dynamic = "force-dynamic";

const tnum = { fontVariantNumeric: "tabular-nums" as const };

const STATUS_BADGE: Record<string, string> = {
  pending_payment: "bg-warning-50 text-warning-700",
  placed: "bg-warning-50 text-warning-700",
  verification_pending: "bg-warning-50 text-warning-700",
  confirmed: "bg-orange-50 text-orange-700",
  payment_verified: "bg-orange-50 text-orange-700",
  packed: "bg-orange-50 text-orange-700",
  shipped: "bg-navy-50 text-navy-800",
  delivered: "bg-success-50 text-success-700",
  cancelled: "bg-danger-50 text-danger-700",
  rejected: "bg-danger-50 text-danger-700"
};

export default async function AdminOrderDetailPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ type?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const type = sp.type === "b2b" ? "b2b" : "b2c";

  // B2C tracking first: a parcel gone quiet is refreshed from Ekart, which can
  // move it — and the order — on before either is read below.
  const tracking = type === "b2c" ? await getOrderTracking(id, { refresh: true }) : [];
  const order = await getAdminOrderDetail(id, type);
  if (!order) notFound();

  // B2C only: B2B orders are a different table and settle their own freight.
  const [shipping, liveBookings, consignments, pastBookings, stoppedBookings] =
    type === "b2c"
      ? await Promise.all([
          getOrderShippingQuote(id),
          listLiveShipments(id),
          listConsignments(id),
          listPastShipments(id),
          listBookingFailures(id)
        ])
      : [null, [], [], [], []];
  const parcels: Record<string, AdminParcel> = Object.fromEntries(
    consignments.map(c => [
      c.seller_id,
      {
        status: c.status,
        delivery_fee: c.delivery_fee,
        fee_source: c.fee_source,
        seller_shipping_charge: c.seller_shipping_charge
      }
    ])
  );
  const bookings: Record<string, AdminBooking> = {};
  for (const b of liveBookings) {
    if (b.status === "cancelled") continue;
    bookings[b.seller_id] = {
      status: b.status,
      awb_code: b.awb_code,
      courier_name: b.courier_name,
      pickup_scheduled_date: b.pickup_scheduled_date,
      label_url: b.label_url,
      last_error: b.last_error
    };
  }
  // Every attempt that did not go through, newest first: refused or cancelled
  // bookings (Ekart's reason for each), and ones our checks stopped before
  // reaching Ekart (088).
  const attempts: Record<string, AdminBookingAttempt[]> = {};
  for (const b of pastBookings) {
    (attempts[b.seller_id] ??= []).push({ stage: "ekart", attempt: b.attempt, at: b.created_at, error: b.last_error });
  }
  for (const f of stoppedBookings) {
    (attempts[f.seller_id] ??= []).push({ stage: "checks", attempt: null, at: f.created_at, error: f.message });
  }
  for (const list of Object.values(attempts)) list.sort((a, b) => b.at.localeCompare(a.at));

  return (
    <div className="space-y-5">
      <Link href="/admin/orders" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-600 hover:text-ink-800">
        <ArrowLeft size={16} strokeWidth={1.75} /> Back to orders
      </Link>

      <div className="flex flex-wrap items-start gap-3 justify-between">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight font-mono">{order.order_no}</h1>
          <p className="text-sm text-ink-500 mt-1">
            Placed {order.placed_at ? new Date(order.placed_at).toLocaleString("en-IN") : "—"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${
            order.order_type === "b2b" ? "bg-b2b-50 text-b2b-500" : "bg-ink-100 text-ink-700"
          }`}>
            {order.order_type.toUpperCase()}
          </span>
          <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill capitalize ${STATUS_BADGE[order.status] ?? "bg-ink-100 text-ink-700"}`}>
            {order.status.replace(/_/g, " ")}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[1fr_320px] gap-5 items-start">
        {/* Items */}
        <div className="bg-white border border-ink-200 rounded-xl overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
              <tr>
                <th className="text-left px-4 py-2.5">Item</th>
                <th className="text-left px-4 py-2.5">Seller</th>
                <th className="text-right px-4 py-2.5">Qty</th>
                <th className="text-right px-4 py-2.5">Unit</th>
                <th className="text-right px-4 py-2.5">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {order.items.map(line => (
                <tr key={line.id}>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{line.name}</div>
                    {variantSummary(line.variant_attributes) && (
                      <div className="text-[12px] font-semibold text-ink-700">
                        {variantSummary(line.variant_attributes)}
                      </div>
                    )}
                    <div className="text-[12px] text-ink-500">
                      {line.brand ? `${line.brand} · ` : ""}
                      {line.condition === "refurbished" ? "Refurbished" : "New"}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-[13px] text-ink-700">
                    {line.seller_name ? (
                      <span className="inline-flex items-center gap-1">
                        <Store size={13} strokeWidth={1.75} className="text-ink-400" />
                        {line.seller_name}
                      </span>
                    ) : (
                      <span className="text-ink-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right text-ink-600" style={tnum}>× {line.qty}</td>
                  <td className="px-4 py-3 text-right text-ink-700" style={tnum}>{rupees(line.unit_price)}</td>
                  <td className="px-4 py-3 text-right font-semibold" style={tnum}>{rupees(line.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="border-t border-ink-200 p-4 space-y-1 text-sm max-w-[280px] ml-auto">
            <Row label="Subtotal" value={rupees(order.subtotal)} />
            {order.discount > 0 && <Row label="Discount" value={`− ${rupees(order.discount)}`} />}
            <Row label="Delivery" value={order.delivery_fee === 0 ? "Free" : rupees(order.delivery_fee)} />
            <Row label="Incl. GST" value={rupees(order.tax)} />
            <div className="flex justify-between items-baseline pt-2 mt-2 border-t border-ink-100">
              <span className="font-bold">Total</span>
              <span className="font-display font-extrabold text-lg" style={tnum}>{rupees(order.total)}</span>
            </div>
          </div>

          {/* Each seller's parcel: its own status and Ekart tracking history. */}
          {consignments.length > 0 && (
            <div className="border-t border-ink-200 p-4 md:p-5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 mb-3">
                {consignments.length > 1 ? `Tracking · ${consignments.length} parcels` : "Tracking"}
              </div>
              <ul className="space-y-4">
                {consignments.map(c => {
                  const t = tracking.find(x => x.seller_id === c.seller_id && x.tracking_id);
                  return (
                    <li key={c.seller_id} className="border border-ink-200 rounded-lg p-3.5">
                      <div className="flex items-center justify-between gap-3 mb-2">
                        <span className="text-[13px] font-semibold text-ink-900 inline-flex items-center gap-1.5 min-w-0">
                          <Store size={13} strokeWidth={1.75} className="text-ink-400 shrink-0" />
                          <span className="truncate">{c.seller_name}</span>
                        </span>
                        <span
                          className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-pill capitalize ${STATUS_BADGE[c.status] ?? "bg-ink-100 text-ink-700"}`}
                        >
                          {c.status}
                        </span>
                      </div>
                      {t ? (
                        <TrackingTimeline tracking={t} showEtd={c.status !== "delivered"} />
                      ) : (
                        <p className="text-[12px] text-ink-500">
                          {c.status === "cancelled"
                            ? c.cancelled_by === "seller"
                              ? `Cancelled by the seller${c.cancel_reason ? `: ${c.cancel_reason}` : ""}${
                                  c.cancelled_at
                                    ? ` (${new Date(c.cancelled_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })})`
                                    : ""
                                }.`
                              : "Cancelled."
                            : c.status === "placed"
                            ? "Waiting for the seller to accept."
                            : c.status === "confirmed"
                              ? "Accepted. Waiting for the seller to press “Ready to ship” (books Ekart)."
                              : "No Ekart booking on this parcel."}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        {/* Right rail: customer + address + payment */}
        <div className="space-y-4">
          <div className="bg-white border border-ink-200 rounded-xl p-5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 mb-3">Customer</div>
            <div className="font-semibold text-ink-900">{order.address_snapshot.name}</div>
            <div className="text-[13px] text-ink-600 mt-1 flex items-center gap-1.5">
              <Mail size={13} strokeWidth={1.75} className="text-ink-400 shrink-0" />
              {order.customer_email ?? "—"}
            </div>
            <div className="text-[13px] text-ink-600 mt-1 flex items-center gap-1.5">
              <Phone size={13} strokeWidth={1.75} className="text-ink-400 shrink-0" />
              {order.address_snapshot.phone}
            </div>
            {order.address_snapshot.alternate_phone && (
              <div className="text-[13px] text-ink-600 mt-1 flex items-center gap-1.5">
                <Phone size={13} strokeWidth={1.75} className="text-ink-400 shrink-0" />
                {order.address_snapshot.alternate_phone}
                <span className="text-ink-400">(alternate)</span>
              </div>
            )}
          </div>

          <div className="bg-white border border-ink-200 rounded-xl p-5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 mb-3 flex items-center gap-1.5">
              <MapPin size={13} strokeWidth={1.75} className="text-orange-600" /> Delivery address
            </div>
            <div className="text-sm leading-relaxed text-ink-700">
              <div>{order.address_snapshot.line1}{order.address_snapshot.line2 ? `, ${order.address_snapshot.line2}` : ""}</div>
              <div>{order.address_snapshot.city}, {order.address_snapshot.state} {order.address_snapshot.pincode}</div>
            </div>
          </div>

          {shipping && <ShippingCostCard result={shipping} bookings={bookings} parcels={parcels} attempts={attempts} />}

          <div className="bg-white border border-ink-200 rounded-xl p-5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 mb-3">Payment</div>
            <div className="text-sm text-ink-700">
              {order.payment_method === "cod" ? "Cash on delivery" : order.payment_method === "bank_transfer" ? "Bank transfer" : "Razorpay"}
              {order.payment_status ? ` · ${order.payment_status}` : ""}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-ink-700">
      <span>{label}</span>
      <span style={tnum}>{value}</span>
    </div>
  );
}
