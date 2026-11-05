import Link from "next/link";
import { Undo2 } from "lucide-react";
import type { ReturningParcel } from "@/features/shipping/tracking";

/**
 * Parcels Ekart is sending back to the seller (RTO) that are still open.
 *
 * An unpaid cash-on-delivery parcel closes itself once Ekart reports it back
 * with the seller — it is listed so nobody is surprised, and says so. Anything
 * paid needs a person: cancel it and refund the customer from the order page.
 * Renders nothing when there are none.
 */
export function ReturningParcelsPanel({ parcels }: { parcels: ReturningParcel[] }) {
  if (parcels.length === 0) return null;
  const needsPerson = parcels.filter(p => !p.closes_itself).length;

  return (
    <section className="rounded-xl border border-warning-500 bg-warning-50 p-4">
      <h2 className="font-display font-extrabold text-base flex items-center gap-2">
        <Undo2 size={16} strokeWidth={2} className="text-warning-700" />
        Returning to seller ({parcels.length})
      </h2>
      <p className="text-[13px] text-ink-700 mt-1">
        Ekart could not deliver these and is sending them back.
        {needsPerson > 0
          ? ` ${needsPerson} paid ${needsPerson === 1 ? "parcel needs" : "parcels need"} you: once it is back, cancel the order and refund the customer.`
          : " All are unpaid cash on delivery and will cancel themselves when Ekart reports them back with the seller."}
      </p>
      <ul className="mt-3 divide-y divide-ink-200 text-[13px]">
        {parcels.map(p => (
          <li key={`${p.order_id}|${p.tracking_id}`} className="py-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <Link
              href={`/admin/orders/${p.order_id}?type=b2c`}
              className="font-mono font-bold text-orange-600 hover:text-orange-700"
              prefetch={false}
            >
              {p.order_no}
            </Link>
            <span className="font-semibold text-ink-900">{p.seller_name}</span>
            <span className="text-ink-600">
              {p.tracking_status}
              {p.tracking_updated_at
                ? ` · ${new Date(p.tracking_updated_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`
                : ""}
            </span>
            <span className="text-ink-600">
              {p.payment_method === "cod" ? "Cash on delivery" : "Paid online"}
              {p.payment_status === "paid" ? " · paid" : p.payment_method === "cod" ? " · not collected" : ""}
            </span>
            <span className={`ml-auto font-semibold ${p.closes_itself ? "text-ink-600" : "text-danger-700"}`}>
              {p.closes_itself
                ? p.back_with_seller
                  ? "Back with the seller — cancelling"
                  : "Will cancel itself when back with the seller"
                : p.back_with_seller
                  ? "Back with the seller — cancel and refund"
                  : "Refund needed once it is back"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
