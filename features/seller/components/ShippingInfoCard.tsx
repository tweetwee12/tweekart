import { Truck, AlertTriangle } from "lucide-react";
import { rupees } from "@/lib/format";
import type { ShippingQuoteResult, ShipmentQuote } from "@/features/shipping/server";

const tnum = { fontVariantNumeric: "tabular-nums" as const };

/**
 * The courier, cost and parcel for THIS seller's part of the order.
 *
 * Two things make it deliberately different from the admin card:
 *
 *  - It shows no margin. What the customer paid against what the courier
 *    charges is platform P&L and none of a seller's business.
 *  - On a multi-seller order it shows only this seller's own consignment,
 *    selected by `sellerId`. The other sellers' costs and pickup locations are
 *    not theirs to see, and the order total would not be their shipment anyway.
 *
 * It exists so a seller packing an order can check the box they are about to
 * hand over matches the one that was quoted — a parcel bigger than quoted is
 * the single most common cause of a courier weight dispute.
 */
export function ShippingInfoCard({ result, sellerId }: { result: ShippingQuoteResult; sellerId: string }) {
  if (!result.ok) return <Shell>{note("Shipping rate unavailable", "This order could not be rated.")}</Shell>;

  const mine: ShipmentQuote | undefined = result.view.shipments.find(s => s.seller_id === sellerId);
  if (!mine) {
    // The order exists but holds nothing of this seller's — or it predates
    // per-seller quoting. Either way there is no shipment to describe.
    return <Shell>{note("No shipment for you", "This order has no consignment attributed to your account.")}</Shell>;
  }

  if (mine.error) {
    const { title, detail } = explain(mine.error, mine.missing ?? []);
    return <Shell>{note(title, detail)}</Shell>;
  }

  return (
    <Shell>
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="font-display font-extrabold text-xl text-ink-900" style={tnum}>
          {rupees(mine.cost)}
        </span>
        <span className="text-[13px] text-ink-600">{mine.courier}</span>
      </div>

      <dl className="mt-3 space-y-1 text-[12px]">
        <Line
          label="Parcel"
          value={
            mine.dimensions
              ? `${mine.weight_kg} kg · ${mine.dimensions.length_cm} × ${mine.dimensions.width_cm} × ${mine.dimensions.height_cm} cm`
              : `${mine.weight_kg} kg`
          }
        />
        {mine.pickup_pincode && <Line label="Picked up from" value={mine.pickup_pincode} />}
        {mine.etd && <Line label="Courier ETA" value={mine.etd} />}
      </dl>

      <p className="text-[11px] text-ink-500 mt-2.5 leading-snug">
        Pack to this size and weight. A heavier or larger parcel than quoted gets re-weighed by the courier and billed
        at the higher rate.
      </p>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-white border border-ink-200 rounded-xl p-5">
      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 mb-3 flex items-center gap-1.5">
        <Truck size={13} strokeWidth={1.75} className="text-ink-400" /> Shipping
      </div>
      {children}
    </div>
  );
}

function note(title: string, detail: string) {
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

function explain(reason: string, missing: string[]): { title: string; detail: string } {
  switch (reason) {
    case "package_not_stated": {
      const named =
        missing.length > 0
          ? `${missing.slice(0, 2).join(", ")}${missing.length > 2 ? ` and ${missing.length - 2} more` : ""}`
          : "your listings";
      return {
        title: "Package size missing",
        detail: `Set the package size and weight on ${named} so this order can be rated.`
      };
    }
    case "no_pickup_location":
      return {
        title: "No pickup address on your account",
        detail: "We have no pickup pincode for you, so couriers cannot be quoted. Contact support to add one."
      };
    case "not_serviceable":
      return {
        title: "No courier for this route",
        detail: "No courier currently runs between your pickup pincode and this delivery address."
      };
    case "not_configured":
      return { title: "Shipping rates unavailable", detail: "Rate lookup is not set up yet. Contact support." };
    default:
      return { title: "Shipping rate unavailable", detail: "The rate could not be fetched. Try again later." };
  }
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-ink-500 shrink-0">{label}</dt>
      <dd className="text-ink-700 text-right" style={tnum}>
        {value}
      </dd>
    </div>
  );
}
