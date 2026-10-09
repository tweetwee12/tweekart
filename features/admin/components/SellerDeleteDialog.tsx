"use client";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { describeDeletion, describeRefusal, type DeleteSellerRefusal, type DeleteSellerSuccess } from "../seller-delete";

// Confirm dialog for deleting a seller account. Deliberately heavier than
// RejectionDialog: this removes data permanently and there is no undo, so the
// admin types the business name to arm the button. Mirrors the API, which
// checks the same name server-side — the typing is not the only guard.
//
// A refusal ('has_sales') is shown inside the dialog rather than thrown away,
// because it is the answer to the admin's question: this seller has sold, here
// is what is holding them, suspend them instead.
export function SellerDeleteDialog({
  open,
  sellerId,
  businessName,
  onClose,
  onDeleted
}: {
  open: boolean;
  sellerId: string;
  businessName: string;
  onClose: () => void;
  onDeleted: (result: DeleteSellerSuccess) => void;
}) {
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<DeleteSellerRefusal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTyped("");
      setRefusal(null);
      setError(null);
      setTimeout(() => ref.current?.focus(), 30);
    }
  }, [open]);

  if (!open) return null;

  const armed = typed.trim().toLowerCase() === businessName.trim().toLowerCase();

  async function submit() {
    if (!armed) return;
    setPending(true);
    setError(null);
    setRefusal(null);
    try {
      const res = await fetch(`/api/admin/sellers/${sellerId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: typed.trim() })
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        onDeleted(data as DeleteSellerSuccess);
        return;
      }
      if (data && data.ok === false) {
        setRefusal(data as DeleteSellerRefusal);
        return;
      }
      setError("Couldn't delete the seller. Please try again.");
    } catch {
      setError("Couldn't reach the server. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[110] bg-[rgba(14,33,49,0.55)] flex items-center justify-center px-4"
      role="dialog"
      aria-modal
      aria-labelledby="seller-delete-title"
    >
      <div className="bg-white rounded-xl shadow-pop max-w-md w-full p-5">
        <div className="flex items-start gap-2.5">
          <span className="shrink-0 w-9 h-9 rounded-pill bg-danger-50 text-danger-700 grid place-items-center">
            <AlertTriangle size={18} strokeWidth={2} />
          </span>
          <div>
            <h3 id="seller-delete-title" className="font-display font-extrabold text-lg leading-tight">
              Delete {businessName}?
            </h3>
            <p className="text-sm text-ink-600 mt-1">
              This permanently removes the seller account and its listings. It cannot be undone.
            </p>
          </div>
        </div>

        {refusal ? (
          <>
            <p className="mt-4 bg-warning-50 border border-warning-100 text-ink-800 text-[13px] rounded-md px-3.5 py-3">
              {describeRefusal(refusal)}
            </p>
            <div className="flex justify-end mt-4">
              <button
                type="button"
                onClick={onClose}
                className="h-10 px-4 rounded-md border border-ink-300 text-sm font-semibold hover:bg-ink-100"
              >
                Close
              </button>
            </div>
          </>
        ) : (
          <>
            <ul className="mt-3.5 text-[13px] text-ink-700 space-y-1 list-disc pl-5">
              <li>Their listings, and any cart or wishlist entries holding them</li>
              <li>Their seller application, verified GSTIN and pickup address</li>
              <li>Their login — unless they have also ordered here, in which case it stays as a customer account</li>
            </ul>
            <p className="mt-3 text-[12px] text-ink-500">
              A seller with sales history can&apos;t be deleted; suspend them instead. This is audit-logged.
            </p>

            <label htmlFor="seller-delete-confirm" className="text-[11px] font-bold text-ink-600 uppercase tracking-wider block mt-4">
              Type the business name to confirm
            </label>
            <input
              id="seller-delete-confirm"
              ref={ref}
              value={typed}
              onChange={e => setTyped(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Enter" && armed && !pending) void submit();
              }}
              autoComplete="off"
              placeholder={businessName}
              className="w-full mt-1 h-10 px-3 rounded-md border border-ink-200 text-sm font-ui outline-none focus:border-orange-500"
            />

            {error && <p className="mt-2.5 text-[13px] font-semibold text-danger-700">{error}</p>}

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
                disabled={!armed || pending}
                className="h-10 px-4 rounded-md bg-danger-500 text-white text-sm font-semibold hover:bg-danger-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {pending ? "Deleting…" : "Delete seller"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// Shown after a delete, once the row has gone, so the admin sees what was
// actually removed rather than the seller silently vanishing from the table.
export function SellerDeletedBanner({ result, onDismiss }: { result: DeleteSellerSuccess; onDismiss: () => void }) {
  return (
    <div className="mb-3 bg-success-50 border border-success-100 rounded-xl px-4 py-3 flex items-start justify-between gap-3">
      <p className="text-[13px] text-ink-800">
        <span className="font-bold">{result.business_name}</span> was deleted.{" "}
        {describeDeletion(result)}
        {result.auth_user_error && (
          <span className="block mt-1 font-semibold text-warning-700">
            The account data is gone, but their login could not be removed ({result.auth_user_error}). It
            grants nothing without a profile — retry from Users if you want it cleared.
          </span>
        )}
      </p>
      <button
        type="button"
        onClick={onDismiss}
        className="text-[12px] font-bold text-ink-500 hover:text-ink-900 shrink-0"
      >
        Dismiss
      </button>
    </div>
  );
}
