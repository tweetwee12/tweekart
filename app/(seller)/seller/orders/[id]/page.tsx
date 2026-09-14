import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Printer, RotateCcw } from "lucide-react";
import { requireSeller } from "@/features/seller/auth";
import { getSellerOrderDetail } from "@/features/seller/server";
import { OrderStatusBadge } from "@/features/seller/components/StatusBadge";
import { OrderTimeline } from "@/features/seller/components/OrderTimeline";
import { OrderFulfillButton } from "@/features/seller/components/OrderFulfillButton";
import { rupees, variantSummary } from "@/lib/format";

export const dynamic = "force-dynamic";

const tnum = { fontVariantNumeric: "tabular-nums" as const };

export default async function SellerOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSeller();
  if (!auth.ok) return null;

  const { id } = await params;
  const order = await getSellerOrderDetail(auth.userId, id);
  if (!order) notFound();

  const hasOpenReturn = order.return_status !== "none" && order.return_status !== "rejected";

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

        {/* Right rail: timeline + action */}
        <div className="space-y-4">
          <OrderTimeline order={order} />
          <div className="bg-white border border-ink-200 rounded-xl p-5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 mb-3">Fulfilment</div>
            <OrderFulfillButton
              orderId={order.order_id}
              status={order.status}
              returnStatus={order.return_status}
              suspended={auth.suspended}
            />
            {order.status !== "cancelled" && (
              <Link
                href={`/seller/orders/labels?ids=${order.order_id}`}
                className="mt-3 h-10 w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-ink-200 text-sm font-semibold text-ink-700 hover:bg-ink-100"
              >
                <Printer size={16} strokeWidth={1.75} /> Shipping label
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
