"use client";
import { useEffect, useState } from "react";
import { Loader2, Truck } from "lucide-react";
import { rupees } from "@/lib/format";

type Row = { label: string; pincode: string; eta_days: number | null; online: number | null; cod: number | null };
type Estimate =
  | { ok: true; pickup_pincode: string; price: number; flat_fee: number; cod_allowed: boolean; rows: Row[] }
  | { ok: false; reason: "invalid" | "no_pickup_pincode" | "not_configured" };

/**
 * While the seller fills in the package, what delivery will cost their buyers
 * and what those buyers will pay in total — from the seller's own pickup
 * pincode to three sample destinations (features/shipping/estimate.ts).
 * Re-asked a moment after the box, weight or price stop changing.
 */
export function DeliveryEstimate({
  url,
  weight,
  length,
  width,
  height,
  price
}: {
  url: string;
  weight: number;
  length: number;
  width: number;
  height: number;
  price: number;
}) {
  const [data, setData] = useState<Estimate | null>(null);
  const [loading, setLoading] = useState(false);
  const [hidden, setHidden] = useState(false);
  const ready = [weight, length, width, height].every(v => Number.isFinite(v) && v > 0);

  useEffect(() => {
    if (!ready) {
      setData(null);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ weight_kg: weight, length_cm: length, width_cm: width, height_cm: height, price }),
          signal: ctrl.signal
        });
        // Not this viewer's to see (e.g. a surface without an estimate route): stay out of the way.
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          setHidden(true);
          return;
        }
        setData((await res.json()) as Estimate);
      } catch {
        // Aborted by a newer change, or offline — the next change asks again.
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 700);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [url, weight, length, width, height, price, ready]);

  if (hidden || !ready) return null;
  if (data && !data.ok && data.reason === "not_configured") return null;

  const hasPrice = price > 0;

  return (
    <div className="col-span-2">
      <div className="rounded-md border border-ink-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] font-bold text-ink-500 uppercase tracking-wider inline-flex items-center gap-1.5">
            <Truck size={13} strokeWidth={1.75} /> Delivery charge estimate
          </div>
          {loading && <Loader2 size={14} className="animate-spin text-ink-400" />}
        </div>

        {!data ? (
          <p className="text-[12px] text-ink-500 mt-2">Working out Ekart&apos;s rates for this box…</p>
        ) : !data.ok ? (
          <p className="text-[12px] text-ink-600 mt-2">
            {data.reason === "no_pickup_pincode"
              ? "Add your pickup address (Account → pickup address) to see delivery charges from your location."
              : "Enter the box size and weight to see the delivery charge."}
          </p>
        ) : (
          <>
            <p className="text-[12px] text-ink-500 mt-1">
              From your pickup pincode {data.pickup_pincode}, for one item
              {hasPrice ? ` at ${rupees(data.price)}` : ""}. The buyer pays delivery on top of your price.
            </p>
            <ul className="mt-2.5 divide-y divide-ink-100">
              {data.rows.map(r => (
                <li key={r.pincode} className="py-2 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="text-[13px] font-semibold text-ink-900">
                      {r.label} <span className="font-normal text-ink-500">({r.pincode})</span>
                    </span>
                    {r.eta_days != null && (
                      <span className="text-[11px] text-ink-500">
                        about {r.eta_days} day{r.eta_days === 1 ? "" : "s"}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 text-[12px] tabular-nums">
                    <Line
                      label="Pay online"
                      fee={r.online}
                      flat={data.flat_fee}
                      price={hasPrice ? data.price : null}
                    />
                    {data.cod_allowed ? (
                      <Line label="Cash on delivery" fee={r.cod} flat={data.flat_fee} price={hasPrice ? data.price : null} />
                    ) : (
                      <span className="text-ink-500">Cash on delivery: not offered above this price</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-ink-500 mt-2.5 leading-snug">
              Estimates. The exact charge is worked out at checkout for each buyer&apos;s pincode. Several of your items
              in one order travel in one box.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function Line({ label, fee, flat, price }: { label: string; fee: number | null; flat: number; price: number | null }) {
  const delivery = fee ?? flat;
  return (
    <span className="text-ink-600">
      {label}: <b className="font-semibold text-ink-900">{rupees(delivery)}</b>
      {fee == null && <span className="text-ink-500"> (flat)</span>}
      {price != null && (
        <>
          {" "}
          → buyer pays <b className="font-bold text-success-700">{rupees(price + delivery)}</b>
        </>
      )}
    </span>
  );
}
