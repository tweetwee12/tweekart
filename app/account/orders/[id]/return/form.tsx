"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

const REASON_COPY: Record<string, string> = {
  reason_too_short: "Please describe the issue in at least 10 characters.",
  reason_too_long:  "Please keep the reason under 1000 characters.",
  not_found:        "Order not found.",
  not_delivered:    "This order isn't marked delivered yet.",
  window_closed:    "The 7-day return window has closed.",
  already_requested:"A return has already been requested for this order.",
  not_authenticated:"Please sign in to continue."
};

export function ReturnForm({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [submitting, setSubmitting] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await fetch("/api/returns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order_id: orderId, reason })
    });
    const body = await res.json().catch(() => ({}));
    setSubmitting(false);
    if (!res.ok || !body.ok) {
      setError(REASON_COPY[body.reason] ?? "Could not submit the request.");
      return;
    }
    startTransition(() => router.push(`/account/orders/${orderId}`));
  }

  const charsLeft = 1000 - reason.length;

  return (
    <form onSubmit={submit} className="bg-white border border-ink-200 rounded-xl p-5 space-y-4">
      <label className="block">
        <span className="text-[11px] font-bold uppercase tracking-wider text-ink-600">
          Why are you returning this order?
        </span>
        <textarea
          value={reason}
          onChange={e => setReason(e.target.value)}
          rows={5}
          maxLength={1000}
          minLength={10}
          required
          className="mt-1 w-full rounded-md border border-ink-200 p-3 text-sm focus:outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100"
          placeholder="Describe what's wrong, the condition of the item, and what you'd like us to do."
        />
        <div className="mt-1 text-[11px] text-ink-500 flex justify-between">
          <span>Minimum 10 characters.</span>
          <span className={charsLeft < 50 ? "text-warning-700 font-semibold" : ""}>
            {charsLeft} left
          </span>
        </div>
      </label>

      {error && (
        <div className="text-[13px] text-danger-700 font-semibold bg-danger-50 rounded-md px-3 py-2">
          {error}
        </div>
      )}

      <div className="flex justify-end gap-3">
        <button
          type="submit"
          disabled={submitting || isPending || reason.trim().length < 10}
          className="h-11 px-5 inline-flex items-center gap-1.5 rounded-md bg-orange-500 text-white font-bold shadow-orange hover:bg-orange-600 disabled:opacity-50"
        >
          {(submitting || isPending) && <Loader2 size={14} className="animate-spin" />}
          Submit return request
        </button>
      </div>
    </form>
  );
}
