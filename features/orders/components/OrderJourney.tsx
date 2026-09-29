import { Check, Package, Truck, X } from "lucide-react";
import type { ParcelJourney } from "@/lib/order-journey";

/**
 * A parcel's road map: status and "Delivery by …" on top, then Ordered →
 * Shipped → Out for delivery → Delivered as a line of checkpoints with a date
 * under each and a truck where the parcel is now (lib/order-journey.ts builds
 * it; the app draws the same thing). Server component, pure CSS.
 */

const IST = "Asia/Kolkata";
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { timeZone: IST, day: "numeric", month: "short" });
const weekday = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { timeZone: IST, weekday: "short", day: "numeric", month: "short" });

export function OrderJourney({ journey }: { journey: ParcelJourney }) {
  const j = journey;
  const cancelled = j.state === "cancelled";
  const delivered = j.state === "delivered";
  // Checkpoints sit at the centre of four equal columns: 12.5%, 37.5%, 62.5%, 87.5%.
  const truckAt = 25 * (j.current + 1);
  const fillTo = delivered ? 87.5 : truckAt;

  return (
    <div>
      <div className="flex items-center gap-3">
        <div className="relative shrink-0 w-12 h-12 rounded-md border border-ink-200 bg-ink-50 grid place-items-center">
          <Package size={22} strokeWidth={1.75} className={cancelled ? "text-ink-400" : "text-orange-600"} />
          <span
            className={`absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full grid place-items-center text-white ring-2 ring-white ${
              cancelled ? "bg-danger-500" : "bg-success-600"
            }`}
          >
            {cancelled ? <X size={12} strokeWidth={3} /> : <Check size={12} strokeWidth={3} />}
          </span>
        </div>
        <div className="min-w-0">
          <div className={`font-display font-extrabold text-[15px] ${cancelled ? "text-danger-700" : "text-ink-900"}`}>
            {j.headline}
          </div>
          <div className="text-[13px] text-ink-600">
            {delivered && j.delivered_at
              ? `Delivered on ${weekday(j.delivered_at)}`
              : j.expected_at && !cancelled
                ? (
                  <>
                    Delivery by <span className="font-semibold text-ink-900">{weekday(j.expected_at)}</span>
                  </>
                )
                : cancelled
                  ? "This parcel will not be delivered."
                  : "Delivery date shown once the seller ships it."}
          </div>
        </div>
      </div>

      {!cancelled && (
        <div className="relative mt-4 select-none" aria-label={`Progress: ${j.headline}`}>
          {/* Bubble over the truck. The truck is only ever at 25%, 50% or 75%, so a centred bubble always fits. */}
          {!delivered && j.note && (
            <div className="relative h-9">
              <div
                className="absolute bottom-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-ink-900 text-white text-[12px] font-semibold px-2.5 py-1 inline-flex items-center gap-1.5 shadow"
                style={{ left: `${truckAt}%` }}
              >
                <span className="w-2 h-2 rounded-full bg-success-600" aria-hidden />
                {j.note}
                <span aria-hidden className="absolute left-1/2 -bottom-1 -translate-x-1/2 w-2 h-2 rotate-45 bg-ink-900" />
              </div>
            </div>
          )}

          {/* The track. */}
          <div className="relative h-6">
            <div className="absolute top-1/2 -translate-y-1/2 h-[3px] bg-ink-200 rounded" style={{ left: "12.5%", right: "12.5%" }} />
            <div
              className="absolute top-1/2 -translate-y-1/2 h-[3px] bg-success-600 rounded"
              style={{ left: "12.5%", width: `${fillTo - 12.5}%` }}
            />
            {j.steps.map((s, i) => (
              <span
                key={s.key}
                className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full grid place-items-center text-white ${
                  s.done ? "bg-success-600" : "bg-ink-300"
                }`}
                style={{ left: `${12.5 + 25 * i}%` }}
              >
                <Check size={14} strokeWidth={3} />
              </span>
            ))}
            {!delivered && (
              <span
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-6 rounded-md bg-navy-800 text-white grid place-items-center"
                style={{ left: `${truckAt}%` }}
                aria-hidden
              >
                <Truck size={15} strokeWidth={2} />
              </span>
            )}
          </div>

          {/* Labels and dates. */}
          <ol className="grid grid-cols-4 mt-2 text-center">
            {j.steps.map(s => (
              <li key={s.key} className="px-0.5">
                <div className={`text-[12px] leading-tight ${s.done ? "font-semibold text-ink-900" : "text-ink-600"}`}>{s.label}</div>
                <div className={`text-[12px] mt-0.5 tabular-nums ${s.done ? "text-ink-700" : "text-ink-400"}`}>
                  {s.at ? day(s.at) : " "}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
