"use client";
import { useEffect, useRef, useState } from "react";

// Reusable reason-required confirm dialog. Caller passes onConfirm(reason).
// Renders inline (no portal) — admin pages are always inside the (admin) layout.
export function RejectionDialog({
  open,
  title,
  ctaLabel,
  ctaTone = "danger",
  onClose,
  onConfirm,
  description
}: {
  open: boolean;
  title: string;
  ctaLabel: string;
  ctaTone?: "danger" | "primary";
  description?: string;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void> | void;
}) {
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) {
      setReason("");
      setTimeout(() => ref.current?.focus(), 30);
    }
  }, [open]);

  if (!open) return null;
  const trimmed = reason.trim();

  async function submit() {
    if (!trimmed) return;
    setPending(true);
    try {
      await onConfirm(trimmed);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[110] bg-[rgba(14,33,49,0.55)] flex items-center justify-center px-4" role="dialog" aria-modal>
      <div className="bg-white rounded-xl shadow-pop max-w-md w-full p-5">
        <h3 className="font-display font-extrabold text-lg">{title}</h3>
        {description && <p className="text-sm text-ink-600 mt-1">{description}</p>}
        <label className="text-[11px] font-bold text-ink-600 uppercase tracking-wider block mt-4">Reason (required)</label>
        <textarea
          ref={ref}
          value={reason}
          onChange={e => setReason(e.target.value)}
          rows={3}
          className="w-full mt-1 px-3 py-2 rounded-md border border-ink-200 text-sm font-ui outline-none focus:border-orange-500"
          placeholder="Explain why — this is audit-logged."
        />
        <div className="flex justify-end gap-2 mt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="h-10 px-4 rounded-md border border-ink-300 text-sm font-semibold hover:bg-ink-100"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={!trimmed || pending}
            className={`h-10 px-4 rounded-md text-white text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed ${
              ctaTone === "danger" ? "bg-danger-500 hover:bg-danger-700" : "bg-orange-500 hover:bg-orange-600"
            }`}
          >
            {pending ? "Saving…" : ctaLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
