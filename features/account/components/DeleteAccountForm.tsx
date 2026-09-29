"use client";
import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { COMPANY } from "@/lib/company";

/** What the server's refusals mean to the customer (/api/account/delete, migration 091). */
const REASONS: Record<string, string> = {
  open_orders: "You have orders that are still on their way or awaiting payment. Delete your account once they are delivered or cancelled.",
  open_returns: "You have a return that is still being processed. Delete your account once it is refunded or closed.",
  not_a_customer: `Seller and business accounts are closed by our support team. Write to ${COMPANY.supportEmail}.`,
  not_authenticated: "Your session has expired. Sign in again to delete your account."
};

export function DeleteAccountForm() {
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = confirm.trim().toUpperCase() === "DELETE";

  async function submit() {
    if (!ready) return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirm: "DELETE" })
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) {
        setError(REASONS[out.reason as string] ?? `We couldn't delete your account. Please try again or write to ${COMPANY.supportEmail}.`);
        return;
      }
      // The login is gone; clear this browser's session and leave.
      await fetch("/auth/signout", { method: "POST" }).catch(() => undefined);
      window.location.href = "/?account_deleted=1";
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="bg-white border border-danger-100 rounded-xl p-5">
      <label className="block">
        <span className="text-sm text-ink-700">
          Type <b className="font-mono">DELETE</b> to confirm
        </span>
        <input
          value={confirm}
          onChange={e => { setConfirm(e.target.value); setError(null); }}
          autoComplete="off"
          className="mt-2 w-full max-w-xs h-10 px-3 rounded-md border border-ink-200 text-sm outline-none focus:border-danger-500"
          aria-label="Type DELETE to confirm"
        />
      </label>
      {error && <p className="text-[13px] text-danger-700 font-semibold mt-3">{error}</p>}
      <button
        type="button"
        disabled={!ready || pending}
        onClick={submit}
        className="mt-4 inline-flex items-center gap-2 h-10 px-4 rounded-md bg-danger-500 text-white text-sm font-bold hover:bg-danger-700 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {pending ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} strokeWidth={2} />}
        Delete my account
      </button>
    </section>
  );
}
