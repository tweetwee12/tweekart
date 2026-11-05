import Link from "next/link";
import { Truck } from "lucide-react";
import { getAuthUserId } from "@/features/cart/server";
import { listUserOrders } from "@/features/orders/server";
import { istDateTime, rupees, variantSummary } from "@/lib/format";
import { statusLabel } from "@/lib/shipment-tracking";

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

/** Orders there is something to track on: paid (or COD) and not cancelled. */
const TRACKABLE = new Set(["placed", "confirmed", "packed", "shipped", "delivered"]);

export default async function AccountOrdersPage() {
  const userId = await getAuthUserId();
  if (!userId) return null;
  const orders = await listUserOrders(userId);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Orders</h1>
        <p className="text-sm text-ink-600 mt-1">All your B2C orders, newest first.</p>
      </header>

      {orders.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
          You haven&apos;t placed any orders yet.{" "}
          <Link href="/" className="text-orange-600 font-semibold hover:underline">Start shopping →</Link>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map(o => {
            const firstItem = o.items[0];
            const moreCount = Math.max(0, o.items.length - 1);
            const trackable = TRACKABLE.has(o.status);
            return (
              // The whole card opens the order (the order number's link is
              // stretched over it); "Track order" sits above that link and
              // jumps straight to the parcel tracking.
              <div
                key={o.id}
                className="relative bg-white border border-ink-200 rounded-xl p-5 hover:shadow-md hover:border-orange-200 transition-all"
              >
                <header className="flex items-center justify-between gap-4">
                  <div>
                    <Link
                      href={`/account/orders/${o.id}`}
                      className="font-bold font-mono text-sm after:absolute after:inset-0 after:content-['']"
                    >
                      {o.order_no}
                    </Link>
                    <div className="text-[12px] text-ink-500">
                      {/* An online order abandoned at payment never gets a placed_at. */}
                      {istDateTime(o.placed_at ?? o.created_at)}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${statusBadge[o.status] ?? "bg-ink-100 text-ink-700"}`}>
                      {o.status.replace("_", " ")}
                    </span>
                    <span className="font-display font-extrabold text-xl tabular-nums">{rupees(o.total)}</span>
                  </div>
                </header>
                <div className="mt-3 flex items-center gap-4 text-sm">
                  {firstItem?.image && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={firstItem.image} alt="" className="w-14 h-14 rounded-lg object-cover bg-ink-100" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{firstItem?.name ?? "—"}</div>
                    {/* Without the size, two orders of the same t-shirt are
                        indistinguishable in this list. */}
                    {variantSummary(firstItem?.variant_attributes) && (
                      <div className="text-[12px] font-semibold text-ink-700 truncate">
                        {variantSummary(firstItem?.variant_attributes)}
                      </div>
                    )}
                    {moreCount > 0 && (
                      <div className="text-[12px] text-ink-500">+ {moreCount} more item{moreCount === 1 ? "" : "s"}</div>
                    )}
                  </div>
                </div>
                {trackable && (
                  <div className="mt-3 pt-3 border-t border-ink-100 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12px] text-ink-600 min-w-0">
                      {o.latest_tracking ? (
                        <>
                          Latest: <b className="font-semibold text-ink-800">{statusLabel(o.latest_tracking)}</b>
                        </>
                      ) : o.status === "delivered" ? (
                        "Delivered"
                      ) : (
                        "Tracking starts once the seller hands it to Ekart"
                      )}
                    </span>
                    <Link
                      href={`/account/orders/${o.id}#tracking`}
                      className="relative z-10 h-9 px-3.5 inline-flex items-center gap-1.5 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange hover:bg-orange-600"
                    >
                      <Truck size={15} strokeWidth={2} /> Track order
                    </Link>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
