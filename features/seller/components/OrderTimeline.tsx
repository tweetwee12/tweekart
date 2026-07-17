import { Check } from "lucide-react";
import type { SellerOrderDetail, SellerOrderStatus } from "../types";

// Linear fulfilment path. Cancelled orders are handled separately (no path).
const STEPS: { key: SellerOrderStatus; label: string }[] = [
  { key: "placed", label: "Placed" },
  { key: "confirmed", label: "Confirmed" },
  { key: "packed", label: "Packed" },
  { key: "shipped", label: "Shipped" },
  { key: "delivered", label: "Delivered" }
];

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function OrderTimeline({ order }: { order: SellerOrderDetail }) {
  if (order.status === "cancelled") {
    return (
      <div className="bg-white border border-ink-200 rounded-xl p-5">
        <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 mb-1">Status</div>
        <p className="text-sm font-semibold text-ink-700">This order was cancelled.</p>
      </div>
    );
  }

  const currentIndex = STEPS.findIndex(s => s.key === order.status);
  // Only the ends carry real timestamps; middle steps show progress only.
  const dateFor = (key: SellerOrderStatus): string | null =>
    key === "placed" ? order.placed_at : key === "delivered" ? order.delivered_at : null;

  return (
    <div className="bg-white border border-ink-200 rounded-xl p-5">
      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 mb-3">Status</div>
      <ol className="space-y-0">
        {STEPS.map((step, i) => {
          const done = i <= currentIndex;
          const current = i === currentIndex;
          const last = i === STEPS.length - 1;
          const date = dateFor(step.key);
          return (
            <li key={step.key} className="flex gap-3">
              <div className="flex flex-col items-center">
                <span
                  className={`flex items-center justify-center w-6 h-6 rounded-full shrink-0 ${
                    done ? "bg-success-600 text-white" : "bg-ink-100 text-ink-400"
                  }`}
                >
                  {done ? <Check size={14} strokeWidth={3} /> : <span className="w-2 h-2 rounded-full bg-ink-300" />}
                </span>
                {!last && <span className={`w-0.5 flex-1 min-h-6 ${i < currentIndex ? "bg-success-600" : "bg-ink-100"}`} />}
              </div>
              <div className="pb-4">
                <div className={`text-sm font-semibold ${done ? "text-ink-800" : "text-ink-400"}`}>
                  {step.label}
                  {current && (
                    <span className="ml-2 text-[10px] font-bold px-2 py-0.5 rounded-pill bg-info-50 text-info-700">
                      Current
                    </span>
                  )}
                </div>
                {date && <div className="text-[12px] text-ink-500 mt-0.5">{dateTime(date)}</div>}
              </div>
            </li>
          );
        })}
      </ol>
      {order.status !== "delivered" && order.estimated_delivery_at && (
        <p className="text-[12px] text-ink-500 mt-1 pt-3 border-t border-ink-100">
          Estimated delivery {new Date(order.estimated_delivery_at).toLocaleDateString("en-IN")}
        </p>
      )}
    </div>
  );
}
