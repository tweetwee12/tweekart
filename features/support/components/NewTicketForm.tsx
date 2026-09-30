"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { TICKET_TOPICS } from "../topics";

const ERRORS: Record<string, string> = {
  invalid_topic: "Pick what this is about.",
  subject_required: "Add a short subject.",
  message_too_short: "Tell us a little more — at least 10 characters.",
  message_too_long: "Please keep it under 4000 characters.",
  order_not_found: "That order isn't on your account."
};

export function NewTicketForm({
  orders,
  initialOrderId,
  initialTopic
}: {
  orders: Array<{ id: string; order_no: string }>;
  initialOrderId: string | null;
  initialTopic: string | null;
}) {
  const router = useRouter();
  const [orderId, setOrderId] = useState(initialOrderId ?? "");
  const [topic, setTopic] = useState(initialTopic ?? "");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    const res = await fetch("/api/support/tickets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order_id: orderId || null, topic, subject, body })
    });
    const out = await res.json().catch(() => ({}));
    setPending(false);
    if (!out.ok) {
      setError(ERRORS[out.reason] ?? "Couldn't send your request. Please try again.");
      return;
    }
    router.push(`/account/support/${out.id}`);
  }

  const field = "w-full h-10 px-3 rounded-md border border-ink-300 text-sm bg-white";
  return (
    <form onSubmit={submit} className="bg-white border border-ink-200 rounded-xl p-5 space-y-4">
      <div>
        <label htmlFor="order" className="font-bold text-sm block mb-1.5">Order</label>
        <select id="order" value={orderId} onChange={e => setOrderId(e.target.value)} className={field}>
          <option value="">Not about a specific order</option>
          {orders.map(o => (
            <option key={o.id} value={o.id}>{o.order_no}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="topic" className="font-bold text-sm block mb-1.5">What is it about?</label>
        <select id="topic" value={topic} onChange={e => setTopic(e.target.value)} className={field} required>
          <option value="">Choose…</option>
          {TICKET_TOPICS.map(t => (
            <option key={t.id} value={t.id}>{t.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="subject" className="font-bold text-sm block mb-1.5">Subject</label>
        <input id="subject" value={subject} onChange={e => setSubject(e.target.value)} maxLength={140} className={field} required />
      </div>
      <div>
        <label htmlFor="body" className="font-bold text-sm block mb-1.5">Message</label>
        <textarea
          id="body"
          rows={6}
          value={body}
          onChange={e => setBody(e.target.value)}
          maxLength={4000}
          className="w-full px-3 py-2 rounded-md border border-ink-300 text-sm"
          placeholder="What happened, and what would you like us to do?"
          required
        />
      </div>
      {error && <p className="text-[13px] font-semibold text-danger-700">{error}</p>}
      <p className="text-[12px] text-ink-500">We reply within 24 hours. You&apos;ll get a case number to follow up with.</p>
      <button
        type="submit"
        disabled={pending}
        className="h-11 px-5 rounded-md bg-orange-500 text-white text-sm font-bold hover:bg-orange-600 disabled:opacity-50"
      >
        {pending ? "Sending…" : "Send request"}
      </button>
    </form>
  );
}
