"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { SellerOrderStatus, SellerReturnStatus } from "../types";

// The single next step a seller may trigger by hand from a given status.
// Mirrors sellerTransitions() in features/shipping/consignments.ts.
type Step = { next: SellerOrderStatus; label: string } | null;

// With Ekart connected, only accepting is manual: "Ready to ship" (the courier
// card) books the pickup, and Ekart's tracking moves it on from there.
const COURIER_MANAGED: Record<SellerOrderStatus, Step> = {
  placed: { next: "confirmed", label: "Accept order" },
  confirmed: null,
  packed: null,
  shipped: null,
  delivered: null,
  cancelled: null
};

const MANUAL: Record<SellerOrderStatus, Step> = {
  placed: { next: "confirmed", label: "Accept order" },
  confirmed: { next: "packed", label: "Mark as packed" },
  packed: { next: "shipped", label: "Mark as shipped" },
  shipped: null,
  delivered: null,
  cancelled: null
};

/** What happens next when there is nothing for the seller to press here. */
const COURIER_NOTE: Partial<Record<SellerOrderStatus, string>> = {
  confirmed: "Pack the parcel, then press “Ready to ship” to book the Ekart pickup.",
  packed: "Waiting for Ekart to collect it. Shipped and delivered update automatically.",
  shipped: "With Ekart. Tracking updates automatically until it is delivered.",
  delivered: "Delivered."
};

export function OrderFulfillButton({
  orderId,
  status,
  returnStatus,
  suspended,
  courierManaged = false
}: {
  orderId: string;
  status: SellerOrderStatus;
  returnStatus: SellerReturnStatus;
  suspended: boolean;
  /** Ekart is connected: the courier, not the seller, moves the parcel past "accepted". */
  courierManaged?: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const action = (courierManaged ? COURIER_MANAGED : MANUAL)[status];
  const blockedByReturn = returnStatus !== "none" && returnStatus !== "rejected";

  async function advance() {
    if (!action || suspended || blockedByReturn) return;
    setPending(true);
    setError(null);
    const res = await fetch(`/api/seller/orders/${orderId}/fulfill`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ next: action.next })
    });
    const data = await res.json().catch(() => ({ ok: false }));
    setPending(false);
    if (!data.ok) {
      setError(data.reason === "transition_blocked" ? "That transition isn't allowed right now" : "Couldn't update");
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-1.5">
      {!action ? (
        <p className="text-[13px] text-ink-500">
          {(courierManaged && COURIER_NOTE[status]) || "No further action from you on this order."}
        </p>
      ) : blockedByReturn ? (
        <p className="text-[13px] text-ink-500">Fulfilment is paused while a return is open on this order.</p>
      ) : (
        <button
          type="button"
          disabled={suspended || pending}
          onClick={advance}
          className="h-11 px-4 inline-flex items-center justify-center rounded-md bg-orange-500 text-white text-sm font-bold shadow-orange disabled:opacity-50 disabled:cursor-not-allowed hover:bg-orange-600"
        >
          {pending ? "…" : action.label}
        </button>
      )}
      {error && <span className="text-[12px] font-semibold text-danger-700">{error}</span>}
    </div>
  );
}
