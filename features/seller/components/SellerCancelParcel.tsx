"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { XCircle } from "lucide-react";

/** Mirrors SELLER_CANCEL_REASONS in features/orders/sellerCancel.ts. */
const REASONS: Array<[string, string]> = [
  ["out_of_stock", "Out of stock"],
  ["cannot_ship_in_time", "Can't ship it in time"],
  ["price_error", "Wrong price on the listing"],
  ["damaged", "Item damaged or defective"],
  ["other", "Other"]
];

const ERRORS: Record<string, string> = {
  not_cancellable: "This order can no longer be cancelled here.",
  courier_booked: "It is booked with the courier — cancel the booking first.",
  reason_required: "Choose a reason.",
  note_required: "Say why, in a few words.",
  suspended: "Your account is suspended.",
  not_found: "Order not found."
};

/**
 * "Cancel my part of this order" (migration 117): the seller's items in it go
 * back to stock and the customer is refunded for them if they paid online.
 * Shown only while the parcel is placed or accepted and not booked with the
 * courier; the server checks all of it again.
 */
export function SellerCancelParcel({ orderId, paidOnline }: { orderId: string; paidOnline: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!reason) return setError(ERRORS.reason_required);
    if (reason === "other" && !note.trim()) return setError(ERRORS.note_required);
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/seller/orders/${orderId}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason_code: reason, note: note.trim() || undefined })
    });
    const data = await res.json().catch(() => ({ ok: false, reason: "failed" }));
    setBusy(false);
    if (!data.ok) return setError(ERRORS[data.reason] ?? "Couldn't cancel. Try again.");
    router.refresh();
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-danger-700 hover:underline underline-offset-2"
      >
        <XCircle size={14} strokeWidth={2} /> Cancel my part of this order
      </button>
    );
  }

  return (
    <div className="mt-3 rounded-md border border-danger-200 bg-danger-50 p-3 space-y-2">
      <p className="text-[13px] font-bold text-danger-700">Cancel your items in this order?</p>
      <p className="text-[12px] text-ink-700">
        They go back into your stock and the customer is told.
        {paidOnline
          ? " They paid online, so they are refunded for these items and their delivery."
          : " It is cash on delivery, so there is nothing to refund."}{" "}
        This can&apos;t be undone.
      </p>
      <label className="block">
        <span className="block text-[12px] font-bold text-ink-700 mb-1">Reason</span>
        <select
          value={reason}
          onChange={e => setReason(e.target.value)}
          className="w-full h-9 rounded-md border border-ink-300 bg-white px-2 text-sm"
        >
          <option value="">Choose…</option>
          {REASONS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="block text-[12px] font-bold text-ink-700 mb-1">Note {reason === "other" ? "" : "(optional)"}</span>
        <input
          value={note}
          onChange={e => setNote(e.target.value)}
          maxLength={300}
          className="w-full h-9 rounded-md border border-ink-300 bg-white px-2 text-sm"
        />
      </label>
      {error && <p className="text-[12px] font-semibold text-danger-700">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={busy}
          className="h-9 px-3 rounded-md bg-danger-600 text-white text-[13px] font-bold hover:bg-danger-700 disabled:opacity-50"
        >
          {busy ? "Cancelling…" : "Cancel these items"}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          disabled={busy}
          className="h-9 px-3 rounded-md border border-ink-300 bg-white text-[13px] font-semibold text-ink-700 hover:bg-ink-100"
        >
          Keep the order
        </button>
      </div>
    </div>
  );
}
