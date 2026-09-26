"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";

/**
 * Live "will Ekart collect from here?" verdict for a pickup pincode.
 *
 * Every pickup-address field shows the same thing — the seller application
 * form, the seller's own address, the admin's edit of it — so the rule is
 * stated once here rather than re-implemented three times with three different
 * wordings for the same refusal.
 *
 * It renders the verdict only; the caller owns the input and decides whether a
 * refusal blocks submission. That split matters because the answer is not
 * always yes/no: a lookup that fails is reported as unknown, never as a
 * refusal, so an Ekart outage cannot silently lock sellers out of their own
 * listings.
 */

export type PickupCheck = {
  pincode: string;
  collectible: boolean;
  city: string | null;
  state: string | null;
  reason?: "invalid_pincode" | "not_configured" | "lookup_failed" | "no_pickup";
};

export type PickupCheckState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "done"; result: PickupCheck };

/** True when the pincode is known-bad: Ekart answered, and the answer was no. */
export function isPickupRefused(state: PickupCheckState): boolean {
  return state.status === "done" && !state.result.collectible && state.result.reason === "no_pickup";
}

/**
 * Debounced lookup for a pincode the user is still typing. Returns the current
 * verdict; pair it with <PickupPincodeVerdict />.
 */
export function usePickupCheck(pincode: string): PickupCheckState {
  const [state, setState] = useState<PickupCheckState>({ status: "idle" });
  // A slow lookup for "74326" must never land after the one for "743263".
  const seq = useRef(0);

  useEffect(() => {
    const pin = (pincode ?? "").trim();
    const mine = ++seq.current;
    if (!/^[1-9][0-9]{5}$/.test(pin)) {
      setState({ status: "idle" });
      return;
    }
    setState({ status: "checking" });
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/serviceability/pickup?pincode=${encodeURIComponent(pin)}`);
        const result = (await res.json()) as PickupCheck;
        if (seq.current === mine) setState({ status: "done", result });
      } catch {
        if (seq.current === mine) {
          setState({ status: "done", result: { pincode: pin, collectible: false, city: null, state: null, reason: "lookup_failed" } });
        }
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [pincode]);

  return state;
}

export function PickupPincodeVerdict({ state }: { state: PickupCheckState }) {
  if (state.status === "idle") return null;
  if (state.status === "checking") {
    return (
      <p className="mt-1.5 inline-flex items-center gap-1.5 text-[12px] font-semibold text-ink-500">
        <Loader2 size={13} className="animate-spin" />
        Checking whether Ekart collects from here&hellip;
      </p>
    );
  }

  const { collectible, city, state: st, reason } = state.result;

  if (collectible) {
    const where = [city, st].filter(Boolean).join(", ");
    return (
      <p className="mt-1.5 inline-flex items-center gap-1.5 text-[12px] font-semibold text-success-700">
        <CheckCircle2 size={13} strokeWidth={2.5} />
        Ekart collects from this pincode{where ? ` (${where})` : ""}.
      </p>
    );
  }

  if (reason === "no_pickup") {
    return (
      <p className="mt-1.5 flex items-start gap-1.5 text-[12px] font-semibold text-danger-700">
        <AlertTriangle size={13} strokeWidth={2.5} className="mt-px shrink-0" />
        <span>
          Ekart does not collect parcels from this pincode. Enter the nearest pincode they do collect from, and a
          pickup address there.
        </span>
      </p>
    );
  }

  // Invalid, unconfigured or unreachable: say so plainly and let the caller
  // decide. None of these mean the address is wrong.
  return (
    <p className="mt-1.5 flex items-start gap-1.5 text-[12px] font-semibold text-ink-500">
      <AlertTriangle size={13} strokeWidth={2.5} className="mt-px shrink-0" />
      <span>
        {reason === "invalid_pincode"
          ? "Enter a valid 6-digit pincode."
          : "Could not reach Ekart to check this pincode. You can carry on; we will check again before your first parcel."}
      </span>
    </p>
  );
}
