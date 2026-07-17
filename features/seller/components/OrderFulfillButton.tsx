"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { SellerOrderStatus, SellerReturnStatus } from "../types";

// The single next step a seller may trigger from a given status. Mirrors the
// server's ALLOWED_TRANSITIONS; delivered is set by logistics, not the seller.
const NEXT_BY_STATUS: Record<SellerOrderStatus, { next: SellerOrderStatus; label: string } | null> = {
  placed: { next: "confirmed", label: "Confirm order" },
  confirmed: { next: "packed", label: "Mark as packed" },
  packed: { next: "shipped", label: "Mark as shipped" },
  shipped: null,
  delivered: null,
  cancelled: null
};

export function OrderFulfillButton({
  orderId,
  status,
  returnStatus,
  suspended
}: {
  orderId: string;
  status: SellerOrderStatus;
  returnStatus: SellerReturnStatus;
  suspended: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const action = NEXT_BY_STATUS[status];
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
        <p className="text-[13px] text-ink-500">No further action from you on this order.</p>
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
