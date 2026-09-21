"use client";
import { useEffect, useState } from "react";
import { Truck, AlertTriangle, Loader2 } from "lucide-react";

type Result = {
  serviceable: boolean;
  eta_days: number | null;
  cod_available: boolean;
  reason?: string;
};

/**
 * Tells the buyer, while they are still typing the address, whether a courier
 * actually reaches this pincode.
 *
 * It WARNS and never blocks. Two reasons, and both matter:
 *
 *  - Ekart answering "not serviceable" is a real signal, but its API being
 *    slow, rate-limited or unconfigured is not — and those are indistinguishable
 *    to a hard gate. Blocking checkout on a third-party API's availability means
 *    an outage there becomes an outage here, with every order lost.
 *  - Serviceability can change between this check and the order shipping.
 *
 * Given `items`, the check is for the basket itself: one box per seller, each
 * from that seller's own pickup pincode. Without them it falls back to the
 * generic platform-origin check, which is only a rough signal.
 *
 * So a negative answer is shown as a caution, and only when the API positively
 * says the pincode is unserved. Every other failure renders nothing at all,
 * because "we couldn't check" is not information a buyer can act on.
 */
export function DeliverabilityNote({
  pincode,
  items
}: {
  pincode: string;
  items?: Array<{ product_id: string; qty: number }>;
}) {
  const [state, setState] = useState<{ loading: boolean; result: Result | null }>({
    loading: false,
    result: null
  });
  // A stable key, so a parent re-rendering with an equal basket does not
  // trigger another lookup.
  const itemsKey = JSON.stringify(
    (items ?? []).map(i => [i.product_id, i.qty]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))
  );

  useEffect(() => {
    const pin = pincode.trim();
    if (!/^[1-9][0-9]{5}$/.test(pin)) {
      setState({ loading: false, result: null });
      return;
    }
    let cancelled = false;
    setState({ loading: true, result: null });
    // Debounced: the field fires on every keystroke and the sixth digit is the
    // only one worth a network call.
    const basket = JSON.parse(itemsKey) as Array<[string, number]>;
    const t = setTimeout(async () => {
      try {
        const res =
          basket.length > 0
            ? await fetch("/api/serviceability", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  pincode: pin,
                  items: basket.map(([product_id, qty]) => ({ product_id, qty }))
                })
              })
            : await fetch(`/api/serviceability?pincode=${encodeURIComponent(pin)}`);
        const data = (await res.json()) as Result;
        if (!cancelled) setState({ loading: false, result: data });
      } catch {
        if (!cancelled) setState({ loading: false, result: null });
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [pincode, itemsKey]);

  if (state.loading) {
    return (
      <p className="col-span-2 -mt-1 text-[12px] text-ink-500 inline-flex items-center gap-1.5">
        <Loader2 size={12} className="animate-spin" /> Checking delivery to this pincode…
      </p>
    );
  }

  const r = state.result;
  if (!r) return null;

  if (r.serviceable) {
    return (
      <p className="col-span-2 -mt-1 text-[12px] text-success-700 font-semibold inline-flex items-center gap-1.5">
        <Truck size={12} strokeWidth={2} />
        {r.eta_days != null ? `Delivers in about ${r.eta_days} day${r.eta_days === 1 ? "" : "s"}` : "We deliver here"}
        {!r.cod_available && <span className="font-medium text-ink-500">· prepaid only</span>}
      </p>
    );
  }

  // Only a definite "no courier serves this" is worth saying. Config and
  // lookup failures are our problem and tell the buyer nothing useful.
  if (r.reason !== "not_serviceable") return null;

  return (
    <p className="col-span-2 -mt-1 text-[12px] text-warning-700 font-semibold inline-flex items-start gap-1.5">
      <AlertTriangle size={12} strokeWidth={2} className="shrink-0 mt-0.5" />
      <span className="font-medium">
        We may not have a courier for this pincode. You can still order — we will contact you if it cannot be
        delivered.
      </span>
    </p>
  );
}
