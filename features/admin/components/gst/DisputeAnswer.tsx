"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Answer a seller's GST dispute: a reply the seller reads on /seller/gst, and
 * Resolve or Reject. A closed dispute can be re-opened. No browser dialogs.
 */
export function DisputeAnswer({ id, status, reply }: { id: string; status: "open" | "resolved" | "rejected"; reply: string | null }) {
  const router = useRouter();
  const [text, setText] = useState(reply ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function send(next: "open" | "resolved" | "rejected") {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(`/api/admin/gst/disputes/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next, reply: text })
      });
      const out = await res.json().catch(() => ({ ok: false }));
      if (out.ok) router.refresh();
      else
        setErr(
          out.reason === "reply_required"
            ? "Write a reply for the seller first (at least 5 characters)."
            : out.reason === "not_set_up"
              ? "Database migration 108 has not been applied yet."
              : `Couldn't save (${out.reason ?? "error"}).`
        );
    } catch {
      setErr("Couldn't reach the server.");
    }
    setBusy(false);
  }

  if (status !== "open") {
    return (
      <button type="button" onClick={() => send("open")} disabled={busy} className="text-[12px] font-semibold text-ink-500 hover:underline disabled:opacity-50">
        Re-open
      </button>
    );
  }
  return (
    <div className="space-y-2">
      <textarea
        value={text}
        onChange={e => setText(e.target.value)}
        maxLength={2000}
        rows={2}
        placeholder="Reply to the seller — what you found and what you did"
        aria-label="Reply to the seller"
        className="w-full rounded-md border border-ink-300 px-2.5 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-orange-500"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => send("resolved")}
          disabled={busy}
          className="h-8 px-3 rounded-md bg-orange-500 text-white text-[12px] font-bold hover:bg-orange-600 disabled:opacity-50"
        >
          Resolve
        </button>
        <button
          type="button"
          onClick={() => send("rejected")}
          disabled={busy}
          className="h-8 px-3 rounded-md border border-ink-300 text-[12px] font-bold hover:bg-ink-100 disabled:opacity-50"
        >
          Reject
        </button>
        {err && <span className="text-[12px] font-semibold text-danger-700">{err}</span>}
      </div>
    </div>
  );
}
