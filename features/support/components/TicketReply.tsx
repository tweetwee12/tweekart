"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Reply box for a support ticket. The customer's version also offers
 * escalation once the first-response target has passed; the admin's version
 * sets the status alongside the reply.
 */
export function TicketReply({
  ticketId,
  mode,
  canEscalate = false,
  closed = false
}: {
  ticketId: string;
  mode: "customer" | "support";
  canEscalate?: boolean;
  closed?: boolean;
}) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [status, setStatus] = useState("awaiting_customer");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function post(url: string, payload: Record<string, unknown>) {
    setPending(true);
    setError(null);
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const out = await res.json().catch(() => ({}));
    setPending(false);
    if (!out.ok) {
      setError("That didn't go through. Please try again.");
      return false;
    }
    router.refresh();
    return true;
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const ok =
      mode === "customer"
        ? await post(`/api/support/tickets/${ticketId}/messages`, { body })
        : await post(`/api/admin/support/${ticketId}`, { body, status });
    if (ok) setBody("");
  }

  return (
    <div className="space-y-3">
      <form onSubmit={send} className="bg-white border border-ink-200 rounded-xl p-4 space-y-3">
        <label htmlFor="reply" className="font-bold text-sm block">
          {mode === "customer" && closed ? "Reopen with a new message" : "Reply"}
        </label>
        <textarea
          id="reply"
          rows={4}
          value={body}
          onChange={e => setBody(e.target.value)}
          maxLength={4000}
          className="w-full px-3 py-2 rounded-md border border-ink-300 text-sm"
        />
        {error && <p className="text-[13px] font-semibold text-danger-700">{error}</p>}
        <div className="flex flex-wrap items-center gap-2">
          {mode === "support" && (
            <select
              value={status}
              onChange={e => setStatus(e.target.value)}
              aria-label="Status after replying"
              className="h-10 px-2 rounded-md border border-ink-300 text-sm bg-white"
            >
              <option value="awaiting_customer">Reply · waiting for customer</option>
              <option value="open">Reply · keep open</option>
              <option value="resolved">Reply · mark resolved</option>
            </select>
          )}
          <button
            type="submit"
            disabled={pending || body.trim().length < 2}
            className="h-10 px-4 rounded-md bg-orange-500 text-white text-sm font-bold hover:bg-orange-600 disabled:opacity-50"
          >
            {pending ? "Sending…" : "Send"}
          </button>
          {mode === "support" && (
            <button
              type="button"
              disabled={pending}
              onClick={() => post(`/api/admin/support/${ticketId}`, { status: "closed" })}
              className="h-10 px-3 rounded-md border border-ink-300 text-sm font-semibold hover:bg-ink-100"
            >
              Close without reply
            </button>
          )}
        </div>
      </form>
      {mode === "customer" && canEscalate && (
        <button
          type="button"
          onClick={() => {
            if (confirm("Escalate this case to a senior support member?")) void post(`/api/support/tickets/${ticketId}/escalate`, {});
          }}
          className="text-[13px] font-bold text-danger-700 hover:underline"
        >
          No reply yet? Escalate this case
        </button>
      )}
    </div>
  );
}
