import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Printer, RotateCcw } from "lucide-react";
import { requireSeller } from "@/features/seller/auth";
import { getSellerOrderDetail } from "@/features/seller/server";
import { OrderStatusBadge } from "@/features/seller/components/StatusBadge";
import { OrderTimeline } from "@/features/seller/components/OrderTimeline";
import { OrderFulfillButton } from "@/features/seller/components/OrderFulfillButton";
import { SellerCancelParcel } from "@/features/seller/components/SellerCancelParcel";
import { ShippingInfoCard } from "@/features/seller/components/ShippingInfoCard";
import { ShipmentBookingCard } from "@/features/seller/components/ShipmentBookingCard";
import { getOrderShippingQuote } from "@/features/shipping/server";
import { getLiveShipment } from "@/features/shipping/booking";
import { listWarehouses } from "@/features/shipping/warehouses";
import { getOrderTracking } from "@/features/shipping/tracking";
import { TrackingTimeline } from "@/features/shipping/components/TrackingTimeline";
import { isEkartConfigured } from "@/lib/ekart";
import { getParcelDocuments } from "@/features/orders/documents";
import { parcelMoney } from "@/features/shipping/consignments";
import { documentDate, ewayBillRequired } from "@/lib/gst-invoice";
import { rupees, variantSummary } from "@/lib/format";

export const dynamic = "force-dynamic";

const tnum = { fontVariantNumeric: "tabular-nums" as const };

export default async function SellerOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSeller();
  if (!auth.ok) return null;

  const { id } = await params;
  // Tracking before the order: a stale parcel is refreshed from Ekart, which
  // can move it on. Scoped to this seller's own parcel, so an order that is
  // not theirs yields nothing here and a 404 below.
  const [tracking] = await getOrderTracking(id, { sellerId: auth.userId, refresh: true });
  const order = await getSellerOrderDetail(auth.userId, id);
  if (!order) notFound();

  const hasOpenReturn = order.return_status !== "none" && order.return_status !== "rejected";
  const courierManaged = isEkartConfigured();
  const [shipping, booking, docs, money, warehouses] = await Promise.all([
    getOrderShippingQuote(id),
    getLiveShipment(id, auth.userId),
    getParcelDocuments(order.order_id, auth.userId),
    parcelMoney([order.order_id], auth.userId),
    listWarehouses(auth.userId)
  ]);
  // This parcel's own invoice (migration 106), and whether moving it needs an
  // e-way bill — goods over ₹50,000, after its share of any coupon.
  const doc = docs.get(auth.userId);
  const share = money.get(order.order_id);
  const goodsValue = share ? Math.max(0, share.items_total - share.discount) : order.total_for_seller;

  return (
    <div className="space-y-5">
      <Link
        href="/seller/orders"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-600 hover:text-ink-800"
      >
        <ArrowLeft size={16} strokeWidth={1.75} /> Back to orders
      </Link>

      <div className="flex flex-wrap items-start gap-3 justify-between">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight font-mono">{order.order_no}</h1>
          <p className="text-sm text-ink-500 mt-1">
            Placed {new Date(order.placed_at).toLocaleDateString("en-IN")} · Ships to {order.buyer_city}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <OrderStatusBadge status={order.status} />
          {hasOpenReturn && (
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-pill bg-warning-50 text-warning-700 inline-flex items-center gap-1">
              <RotateCcw size={11} strokeWidth={2} /> Return {order.return_status}
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[1fr_320px] gap-5 items-start">
        {/* Items */}
        <div className="bg-white border border-ink-200 rounded-xl overflow-x-auto">
          <table className="w-full min-w-[420px] text-sm">
            <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
              <tr>
                <th className="text-left px-4 py-2.5">Item</th>
                <th className="text-right px-4 py-2.5">Qty</th>
                <th className="text-right px-4 py-2.5">Unit</th>
                <th className="text-right px-4 py-2.5">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {order.items.map(line => (
                <tr key={line.id}>
                  <td className="px-4 py-3 font-semibold">
                    {line.product_name}
                    {variantSummary(line.variant_attributes) && (
                      <div className="text-[12px] text-ink-500 font-normal">
                        {variantSummary(line.variant_attributes)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right text-ink-600" style={tnum}>× {line.qty}</td>
                  <td className="px-4 py-3 text-right text-ink-700" style={tnum}>{rupees(line.unit_price)}</td>
                  <td className="px-4 py-3 text-right font-semibold" style={tnum}>{rupees(line.line_total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-ink-200">
                <td colSpan={3} className="px-4 py-3 text-right text-[12px] font-bold uppercase tracking-wider text-ink-500">
                  Your revenue
                </td>
                <td className="px-4 py-3 text-right font-extrabold text-success-700" style={tnum}>
                  {rupees(order.total_for_seller)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Right rail: progress, then the seller's next step, then the courier. */}
        <div className="space-y-4">
          <OrderTimeline order={order} />
          <div className="bg-white border border-ink-200 rounded-xl p-5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 mb-3">Fulfilment</div>
            <OrderFulfillButton
              orderId={order.order_id}
              status={order.status}
              returnStatus={order.return_status}
              suspended={auth.suspended}
              courierManaged={courierManaged}
            />
            {/* Until it is booked with the courier, the seller can cancel
                their own part (117). */}
            {(order.status === "placed" || order.status === "confirmed") && !booking && !auth.suspended && (
              <SellerCancelParcel orderId={order.order_id} paidOnline={order.paid_online} />
            )}
            {order.status === "cancelled" && order.cancelled_by === "seller" && (
              <p className="mt-3 text-[12px] text-ink-600">
                You cancelled this{order.cancel_reason ? ` — ${order.cancel_reason}` : ""}.
                {order.paid_online ? " The customer is refunded for your items." : ""}
              </p>
            )}
            {order.status !== "cancelled" &&
              (courierManaged ? (
                // Ekart's label is the one to print (courier card below); our
                // own sheet is only a packing list for inside the box.
                <Link
                  href={`/seller/orders/labels?ids=${order.order_id}`}
                  className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-ink-600 hover:text-ink-900 underline underline-offset-2"
                >
                  Packing slip
                </Link>
              ) : (
                <Link
                  href={`/seller/orders/labels?ids=${order.order_id}`}
                  className="mt-3 h-10 w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-ink-200 text-sm font-semibold text-ink-700 hover:bg-ink-100"
                >
                  <Printer size={16} strokeWidth={1.75} /> Shipping label
                </Link>
              ))}
            {/* The seller's own invoice for this parcel (migration 106). */}
            <div className="mt-3 pt-3 border-t border-ink-100 text-[12px] text-ink-600">
              {doc?.invoice_no ? (
                <>
                  Invoice <span className="font-mono font-semibold text-ink-800">{doc.invoice_no}</span>
                  {doc.invoice_date ? ` · ${documentDate(doc.invoice_date)}` : ""}
                  {" · "}
                  <Link
                    href={`/seller/sales/orders/${order.order_id}/invoice`}
                    className="font-semibold underline underline-offset-2 hover:text-ink-900"
                  >
                    View
                  </Link>
                </>
              ) : (
                "Your invoice number is given when you accept the order."
              )}
            </div>
          </div>
          <ShipmentBookingCard
            orderId={order.order_id}
            orderStatus={order.status}
            booking={
              booking && booking.status !== "cancelled"
                ? {
                    status: booking.status,
                    awb_code: booking.awb_code,
                    courier_name: booking.courier_name,
                    pickup_scheduled_date: booking.pickup_scheduled_date,
                    label_url: booking.label_url,
                    last_error: booking.last_error,
                    payment_mode: booking.payment_mode,
                    collectable_amount: booking.collectable_amount
                  }
                : null
            }
            configured={courierManaged}
            suspended={auth.suspended}
            warehouses={warehouses.items.map(w => ({ id: w.id, label: w.label, city: w.city, pincode: w.pincode, is_default: w.is_default }))}
            ewayBill={{
              required: ewayBillRequired(goodsValue),
              goodsValue,
              invoiceNo: doc?.invoice_no ?? null,
              number: doc?.eway_bill_no ?? null
            }}
          />
          {tracking?.tracking_id && (
            <div className="bg-white border border-ink-200 rounded-xl p-5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 mb-3">Tracking</div>
              <TrackingTimeline tracking={tracking} showEtd={order.status !== "delivered"} />
            </div>
          )}
          <ShippingInfoCard result={shipping} sellerId={auth.userId} />
        </div>
      </div>
    </div>
  );
}
