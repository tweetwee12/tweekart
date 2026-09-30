import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, MapPin, Truck } from "lucide-react";
import { getAuthUserId } from "@/features/cart/server";
import { getUserOrderDetail } from "@/features/orders/server";
import { rupees, variantSummary } from "@/lib/format";
import { TrackingTimeline } from "@/features/shipping/components/TrackingTimeline";
import { OrderJourney } from "@/features/orders/components/OrderJourney";
import { OrderActions } from "./actions";

export const dynamic = "force-dynamic";

const statusBadge: Record<string, string> = {
  pending_payment: "bg-warning-50 text-warning-700",
  placed:          "bg-warning-50 text-warning-700",
  confirmed:       "bg-orange-50 text-orange-700",
  packed:          "bg-orange-50 text-orange-700",
  shipped:         "bg-navy-50 text-navy-800",
  delivered:       "bg-success-50 text-success-700",
  cancelled:       "bg-danger-50 text-danger-700"
};

/** What is happening to a parcel before the courier's own updates say it better. */
const PARCEL_NOTE: Record<string, string> = {
  placed: "Waiting for the seller to accept your order.",
  confirmed: "The seller has accepted your order and is packing it.",
  packed: "Packed and ready. Ekart will collect it from the seller.",
  shipped: "On its way with Ekart."
};

/** Courier statuses arrive in any case ("OUT FOR DELIVERY"); the UI speaks in sentence case. */
function sentenceCase(s: string): string {
  const lower = s.toLowerCase().replace(/_/g, " ");
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** An ETA arrives as an ISO timestamp, "2026-09-19 18:00:00", or "Sep 19, 2026". */
function formatEtd(etd: string): string {
  const d = new Date(etd.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? etd : d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

const RETURN_LABEL: Record<string, string> = {
  requested: "Under review",
  approved: "Approved",
  rejected: "Rejected",
  received: "Item received",
  refunded: "Refunded"
};
const RETURN_BADGE: Record<string, string> = {
  requested: "bg-warning-50 text-warning-700",
  approved: "bg-orange-50 text-orange-700",
  rejected: "bg-danger-50 text-danger-700",
  received: "bg-orange-50 text-orange-700",
  refunded: "bg-success-50 text-success-700"
};
const RETURN_NEXT: Record<string, string> = {
  requested: "We're reviewing your request, usually within 2 working days.",
  approved: "Approved — we'll arrange the pickup. Keep the item packed with its tags and accessories.",
  rejected: "",
  received: "We've received the item and are checking it. Your refund follows once it passes.",
  refunded: "Done — your refund has been issued."
};
const REFUND_LABEL: Record<string, string> = {
  initiated: "In progress",
  processed: "Credited",
  failed: "Failed — being retried",
  awaiting_details: "Waiting for your details"
};
const REFUND_BADGE: Record<string, string> = {
  initiated: "bg-warning-50 text-warning-700",
  processed: "bg-success-50 text-success-700",
  failed: "bg-danger-50 text-danger-700",
  awaiting_details: "bg-warning-50 text-warning-700"
};
const REFUND_CAUSE: Record<string, string> = {
  cancellation: "Order cancelled",
  return: "Return",
  late_payment: "Payment received after the order expired",
  duplicate_payment: "Duplicate payment",
  admin: "Refund"
};

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return null;
  const { id } = await params;
  const order = await getUserOrderDetail(userId, id);
  if (!order) notFound();

  const returnDeadline = order.return_deadline_iso
    ? new Date(order.return_deadline_iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
    : null;

  return (
    <div className="space-y-5">
      <Link href="/account/orders" className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink-600 hover:text-orange-600">
        <ArrowLeft size={14} strokeWidth={2} /> Back to orders
      </Link>

      <header className="bg-white border border-ink-200 rounded-xl p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="font-mono font-bold text-sm">{order.order_no}</div>
            <div className="text-[12px] text-ink-500 mt-0.5">
              {order.placed_at ? new Date(order.placed_at).toLocaleString("en-IN") : "draft"}
            </div>
          </div>
          <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${statusBadge[order.status] ?? "bg-ink-100 text-ink-700"}`}>
            {order.status.replace("_", " ")}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 text-[12px]">
          <div>
            <div className="font-bold uppercase tracking-wider text-ink-600">Payment</div>
            <div className="text-ink-700 mt-1">
              {order.payment_method === "cod" ? "Cash on delivery" : "Razorpay"} · {order.payment_status}
            </div>
          </div>
          {order.delivered_at && (
            <div>
              <div className="font-bold uppercase tracking-wider text-ink-600">Delivered</div>
              <div className="text-ink-700 mt-1">
                {new Date(order.delivered_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
              </div>
            </div>
          )}
        </div>

        <OrderActions
          orderId={order.id}
          canCancel={order.can_cancel}
          returnStatus={order.return_status}
          returnDeadline={returnDeadline}
          returnDamageOnly={order.return_damage_only}
          paymentMethod={order.payment_method}
          paymentStatus={order.payment_status}
          total={order.total}
        />
      </header>

      {/* The customer's return request and where it stands (094). A rejection
          shows the reviewer's reason, with the way to contest it. */}
      {order.return_request && (
        <section className="bg-white border border-ink-200 rounded-xl p-5">
          <h2 className="font-display font-extrabold text-base mb-2">Return request</h2>
          <p className="text-sm">
            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${RETURN_BADGE[order.return_request.status] ?? "bg-ink-100 text-ink-700"}`}>
              {(RETURN_LABEL[order.return_request.status] ?? order.return_request.status).toUpperCase()}
            </span>
            <span className="ml-2 text-ink-600">
              Requested {new Date(order.return_request.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
              {order.return_request.resolution ? ` · ${order.return_request.resolution === "replacement" ? "replacement" : "refund"} requested` : ""}
            </span>
          </p>
          <p className="text-[13px] text-ink-600 mt-2">{RETURN_NEXT[order.return_request.status] ?? ""}</p>
          {order.return_request.reviewer_note && (
            <p className="text-[13px] text-ink-700 mt-2 bg-ink-100 rounded-md p-2.5">
              <b>{order.return_request.status === "rejected" ? "Reason: " : "Note from Tweekart: "}</b>
              {order.return_request.reviewer_note}
            </p>
          )}
          {order.return_request.status === "rejected" && (
            <Link
              href={`/account/support/new?order=${order.id}&topic=return_refund`}
              className="inline-block mt-2 text-[13px] font-bold text-orange-600 hover:text-orange-700"
            >
              Disagree? Ask us to review it again
            </Link>
          )}
        </section>
      )}

      {/* Refunds (094): amount, method, status, reference and expected date. */}
      {order.refunds.length > 0 && (
        <section className="bg-white border border-ink-200 rounded-xl p-5">
          <h2 className="font-display font-extrabold text-base mb-2">Refunds</h2>
          <ul className="divide-y divide-ink-100">
            {order.refunds.map(r => (
              <li key={r.id} className="py-2.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(r.amount)}</span>
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${REFUND_BADGE[r.status]}`}>{REFUND_LABEL[r.status]}</span>
                </div>
                <div className="text-[12px] text-ink-500 mt-0.5">
                  {REFUND_CAUSE[r.cause]} · {r.method === "razorpay" ? "to your original payment method" : r.method === "upi" ? "to your UPI ID" : "to your bank account"}
                  {r.status === "processed" && r.processed_at
                    ? ` · credited ${new Date(r.processed_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`
                    : r.expected_by
                      ? ` · expected by ${new Date(r.expected_by).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`
                      : ""}
                  {r.reference ? <> · ref <span className="font-mono">{r.reference}</span></> : null}
                </div>
                {r.status === "failed" && (
                  <div className="text-[12px] text-danger-700 mt-0.5">This refund didn&apos;t go through. Our team has been alerted and will retry it.</div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {order.parcels.length > 0 && order.status !== "pending_payment" && (
        <section id="tracking" className="bg-white border border-ink-200 rounded-xl p-5 scroll-mt-24">
          <h2 className="font-display font-extrabold text-base">
            {order.parcels.length > 1 ? `Arriving in ${order.parcels.length} parcels` : "Your parcel"}
          </h2>
          {order.parcels.length > 1 && (
            <p className="text-[12px] text-ink-500 mt-1">
              Items from different sellers ship separately and may arrive on different days.
            </p>
          )}
          <ul className="mt-3 space-y-3">
            {order.parcels.map((p, i) => (
              <li key={i} className="border border-ink-200 rounded-lg p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-ink-900">
                      {order.parcels.length > 1 ? `Parcel ${i + 1} · ` : ""}Sold by {p.seller_name}
                    </div>
                    <div className="text-[12px] text-ink-500 mt-0.5 line-clamp-2">{p.item_names.join(", ")}</div>
                  </div>
                  <span
                    className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-pill ${statusBadge[p.status] ?? "bg-ink-100 text-ink-700"}`}
                  >
                    {p.status.replace("_", " ")}
                  </span>
                </div>
                {p.journey && (
                  <div className="mt-3 pt-3 border-t border-ink-100">
                    <OrderJourney journey={p.journey} />
                  </div>
                )}
                <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
                  <dt className="text-ink-500">Delivery charge</dt>
                  <dd className="text-right text-ink-700 tabular-nums">
                    {p.delivery_fee === 0 ? (p.fee_source === "seller" ? "Free (paid by seller)" : "Free") : rupees(p.delivery_fee)}
                  </dd>
                  {/* A booked parcel's courier, ETA and history are in its timeline below. */}
                  {!p.tracking && p.courier_name && (
                    <>
                      <dt className="text-ink-500">Courier</dt>
                      <dd className="text-right text-ink-700">{p.courier_name}</dd>
                    </>
                  )}
                  {!p.tracking && p.awb_code && (
                    <>
                      <dt className="text-ink-500">Tracking number</dt>
                      <dd className="text-right text-ink-700 font-mono">{p.awb_code}</dd>
                    </>
                  )}
                  {!p.tracking && p.tracking_status && p.status !== "delivered" && (
                    <>
                      <dt className="text-ink-500">Latest update</dt>
                      <dd className="text-right text-ink-700">{sentenceCase(p.tracking_status)}</dd>
                    </>
                  )}
                  {!p.tracking && p.etd && p.status !== "delivered" && (
                    <>
                      <dt className="text-ink-500">Expected by</dt>
                      <dd className="text-right text-ink-700">{formatEtd(p.etd)}</dd>
                    </>
                  )}
                  {p.delivered_at && (
                    <>
                      <dt className="text-ink-500">Delivered</dt>
                      <dd className="text-right text-ink-700">
                        {new Date(p.delivered_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                      </dd>
                    </>
                  )}
                </dl>
                {PARCEL_NOTE[p.status] && !p.tracking?.events.some(e => e.source === "ekart") && (
                  <p className="mt-2.5 text-[12px] text-ink-600">{PARCEL_NOTE[p.status]}</p>
                )}
                {p.tracking && (
                  <div className="mt-3 pt-3 border-t border-ink-100">
                    <TrackingTimeline tracking={p.tracking} showEtd={p.status !== "delivered"} />
                  </div>
                )}
                {!p.tracking && p.tracking_url && p.status !== "delivered" && (
                  <a
                    href={p.tracking_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2.5 inline-flex items-center gap-1 text-[13px] font-bold text-orange-600 hover:text-orange-700"
                  >
                    <Truck size={14} strokeWidth={2} /> Track this parcel
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display font-extrabold text-base">Items</h2>
          <Link
            href={`/orders/${order.id}/invoice`}
            className="text-[13px] font-bold text-orange-600 hover:text-orange-700"
            prefetch={false}
          >
            View invoice
          </Link>
        </div>
        <ul className="divide-y divide-ink-100">
          {order.items.map(it => {
            const variant = variantSummary(it.variant_attributes);
            // Two sizes of one product are two lines sharing a product_id.
            const key = `${it.product_id}|${variant ?? ""}`;
            const thumb = it.image && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={it.image} alt="" className="w-14 h-14 rounded-lg object-cover bg-ink-100 shrink-0" />
            );
            return (
              <li key={key} className="py-3 flex items-center gap-4">
                {/* Linked only while the listing is still open to customers —
                    `slug` is null once a seller pulls it, and the line then
                    renders as plain text rather than a link into a 404. */}
                {it.slug ? (
                  <Link href={`/products/${it.slug}`} prefetch={false} className="shrink-0">
                    {thumb}
                  </Link>
                ) : (
                  thumb
                )}
                <div className="min-w-0 flex-1">
                  {it.slug ? (
                    <Link
                      href={`/products/${it.slug}`}
                      prefetch={false}
                      className="font-semibold truncate block hover:text-orange-600"
                    >
                      {it.name}
                    </Link>
                  ) : (
                    <div className="font-semibold truncate">{it.name}</div>
                  )}
                  {variant && <div className="text-[12px] font-semibold text-ink-700">{variant}</div>}
                  <div className="text-[12px] text-ink-500">
                    {it.brand ? `${it.brand} · ` : ""}
                    {it.condition === "refurbished" ? "Refurbished" : "New"}
                  </div>
                  <div className="text-[12px] text-ink-500 tabular-nums">
                    {rupees(it.unit_price)} × {it.qty}
                  </div>
                </div>
                <div className="font-bold shrink-0 tabular-nums">{rupees(it.line_total)}</div>
              </li>
            );
          })}
        </ul>

        <div className="border-t border-ink-100 mt-3 pt-3 space-y-1 text-sm">
          <Row label="Subtotal" value={rupees(order.subtotal)} />
          {order.discount > 0 && <Row label="Discount" value={`− ${rupees(order.discount)}`} muted />}
          <Row label="Delivery" value={order.delivery_fee === 0 ? "Free" : rupees(order.delivery_fee)} />
          <Row label="Incl. GST" value={rupees(order.tax)} />
          <div className="flex justify-between items-baseline pt-2 mt-2 border-t border-ink-100">
            <span className="font-bold">Total</span>
            <span className="font-display font-extrabold text-xl tabular-nums">{rupees(order.total)}</span>
          </div>
        </div>
      </section>

      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base mb-3 flex items-center gap-2">
          <MapPin size={16} strokeWidth={1.75} className="text-orange-600" />
          Delivery address
        </h2>
        <div className="text-sm leading-relaxed text-ink-700">
          <div className="font-semibold text-ink-900">{order.address_snapshot.name}</div>
          <div>{order.address_snapshot.line1}{order.address_snapshot.line2 ? `, ${order.address_snapshot.line2}` : ""}</div>
          <div>{order.address_snapshot.city}, {order.address_snapshot.state} {order.address_snapshot.pincode}</div>
          <div className="text-ink-500 mt-1">{order.address_snapshot.phone}</div>
        </div>
      </section>
    </div>
  );
}

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className={`flex justify-between ${muted ? "text-success-700" : "text-ink-700"}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
