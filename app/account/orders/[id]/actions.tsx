"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { RotateCcw, X, Loader2 } from "lucide-react";

type ReturnStatus = "eligible" | "window_closed" | "already_requested" | "not_delivered";

export function OrderActions({
  orderId,
  canCancel,
  returnStatus,
  returnDeadline,
  returnDamageOnly = false
}: {
  orderId: string;
  canCancel: boolean;
  returnStatus: ReturnStatus;
  returnDeadline: string | null;
  /** Only non-returnable items: a return is for damaged, defective or wrong items only. */
  returnDamageOnly?: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (!canCancel && returnStatus !== "eligible" && returnStatus !== "already_requested") {
    return null;
  }

  async function cancel() {
    if (!confirm("Cancel this order? Your reserved stock will be released immediately.")) return;
    setError(null);
    const res = await fetch(`/api/orders/${orderId}/cancel`, { method: "POST" });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.ok) {
      setError(body.reason ?? "Could not cancel");
      return;
    }
    startTransition(() => router.refresh());
  }

  return (
    <div className="mt-4 pt-4 border-t border-ink-100 flex flex-wrap items-center gap-3">
      {canCancel && (
        <button
          type="button"
          onClick={cancel}
          disabled={isPending}
          className="h-10 px-4 inline-flex items-center gap-1.5 rounded-md border border-danger-500 text-danger-700 text-sm font-bold hover:bg-danger-50 disabled:opacity-50"
        >
          {isPending ? <Loader2 size={14} className="animate-spin" /> : <X size={14} strokeWidth={2} />}
          Cancel order
        </button>
      )}

      {returnStatus === "eligible" && (
        <Link
          href={`/account/orders/${orderId}/return`}
          className="h-10 px-4 inline-flex items-center gap-1.5 rounded-md border border-ink-300 text-sm font-bold text-ink-800 hover:bg-ink-100"
        >
          <RotateCcw size={14} strokeWidth={2} />
          Request return
          {returnDeadline && <span className="text-[11px] font-semibold text-ink-500">by {returnDeadline}</span>}
        </Link>
      )}
      {returnStatus === "eligible" && returnDamageOnly && (
        <p className="basis-full text-[12px] text-ink-500">
          These items aren&apos;t returnable, except if they arrived damaged, defective or different from what you ordered.
        </p>
      )}

      {returnStatus === "already_requested" && (
        <div className="text-[13px] text-ink-600">
          Return request submitted — admin is reviewing it.
        </div>
      )}

      {error && (
        <div className="text-[12px] text-danger-700 font-semibold">{error}</div>
      )}
    </div>
  );
}
