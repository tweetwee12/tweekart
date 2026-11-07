"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { RotateCcw, X, Loader2, LifeBuoy } from "lucide-react";

type ReturnStatus = "eligible" | "window_closed" | "already_requested" | "not_delivered";

const CANCEL_ERRORS: Record<string, string> = {
  courier_booked: "The courier has already been booked for this order, so it can't be cancelled now. Once it's delivered you can request a return.",
  not_cancellable: "This order can no longer be cancelled.",
  not_found: "We couldn't find this order."
};

export function OrderActions({
  orderId,
  canCancel,
  returnStatus,
  returnDeadline,
  returnDamageOnly = false,
  paymentMethod,
  paymentStatus,
  total
}: {
  orderId: string;
  canCancel: boolean;
  returnStatus: ReturnStatus;
  returnDeadline: string | null;
  /** Only non-returnable items: a return is for damaged, defective or wrong items only. */
  returnDamageOnly?: boolean;
  paymentMethod: "razorpay" | "cod";
  paymentStatus: string;
  total: number;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Set the moment a cancel starts, before React re-renders: a second tap in
  // that gap would send a second request, which the server refuses ("can no
  // longer be cancelled") right after the first one succeeded.
  const inFlight = useRef(false);
  const [cancelling, setCancelling] = useState(false);
  const busy = cancelling || isPending;

  // What cancelling does to the money, said before the customer confirms.
  const refundNote =
    paymentMethod === "razorpay" && paymentStatus === "paid"
      ? `You paid ₹${total.toLocaleString("en-IN")} online. It will be refunded in full to your original payment method — banks usually take 5–7 working days.`
      : paymentMethod === "cod"
        ? "This is a cash-on-delivery order, so nothing has been charged and there is nothing to refund."
        : "No payment has been taken for this order.";

  async function cancel() {
    if (inFlight.current) return;
    if (!confirm(`Cancel this order?\n\n${refundNote}\n\nThis can't be undone.`)) return;
    inFlight.current = true;
    setCancelling(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/cancel`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        setError(CANCEL_ERRORS[body.reason] ?? "Could not cancel this order. Please try again or contact support.");
        return;
      }
      startTransition(() => router.refresh());
    } catch {
      setError("Couldn't reach Tweekart. Check your connection and try again.");
    } finally {
      inFlight.current = false;
      setCancelling(false);
    }
  }

  return (
    <div className="mt-4 pt-4 border-t border-ink-100 flex flex-wrap items-center gap-3">
      {canCancel && (
        <button
          type="button"
          onClick={cancel}
          disabled={busy}
          aria-busy={busy}
          className="h-10 px-4 inline-flex items-center gap-1.5 rounded-md border border-danger-500 text-danger-700 text-sm font-bold hover:bg-danger-50 disabled:opacity-50"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <X size={14} strokeWidth={2} />}
          {busy ? "Cancelling…" : "Cancel order"}
        </button>
      )}

      {returnStatus === "eligible" && (
        <Link
          href={`/account/orders/${orderId}/return`}
          className="h-10 px-4 inline-flex items-center gap-1.5 rounded-md border border-ink-300 text-sm font-bold text-ink-800 hover:bg-ink-100"
        >
          <RotateCcw size={14} strokeWidth={2} />
          Return or replace
          {returnDeadline && <span className="text-[11px] font-semibold text-ink-500">by {returnDeadline}</span>}
        </Link>
      )}

      {/* Order-linked support (094): the ticket starts with this order attached. */}
      <Link
        href={`/account/support/new?order=${orderId}`}
        className="h-10 px-4 inline-flex items-center gap-1.5 rounded-md border border-ink-300 text-sm font-bold text-ink-800 hover:bg-ink-100"
      >
        <LifeBuoy size={14} strokeWidth={2} />
        Help with this order
      </Link>

      {canCancel && <p className="basis-full text-[12px] text-ink-500">{refundNote}</p>}
      {returnStatus === "eligible" && returnDamageOnly && (
        <p className="basis-full text-[12px] text-ink-500">
          These items aren&apos;t returnable, except if they arrived damaged, defective or different from what you ordered.
        </p>
      )}

      {error && <div className="basis-full text-[12px] text-danger-700 font-semibold">{error}</div>}
    </div>
  );
}
