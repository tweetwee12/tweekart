// Shared bits for the customer and admin support pages (migration 094).
import type { TicketStatus } from "../topics";

export const STATUS_LABEL: Record<TicketStatus, string> = {
  open: "Open",
  awaiting_customer: "Waiting for you",
  resolved: "Resolved",
  closed: "Closed"
};

const STATUS_BADGE: Record<TicketStatus, string> = {
  open: "bg-warning-50 text-warning-700",
  awaiting_customer: "bg-orange-50 text-orange-700",
  resolved: "bg-success-50 text-success-700",
  closed: "bg-ink-100 text-ink-600"
};

export function StatusChip({ status, escalated, admin = false }: { status: TicketStatus; escalated?: boolean; admin?: boolean }) {
  // "Waiting for you" is the customer's view of awaiting_customer.
  const label = admin && status === "awaiting_customer" ? "Waiting for customer" : STATUS_LABEL[status];
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${STATUS_BADGE[status]}`}>{label.toUpperCase()}</span>
      {escalated && <span className="text-[11px] font-bold px-2 py-0.5 rounded-pill bg-danger-50 text-danger-700">ESCALATED</span>}
    </span>
  );
}

export function when(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

/** A ticket's message thread; `viewer` decides whose messages sit on the right. */
export function Thread({
  messages,
  viewer
}: {
  messages: Array<{ id: string; author_role: "customer" | "support"; body: string; created_at: string }>;
  viewer: "customer" | "support";
}) {
  return (
    <ul className="space-y-3">
      {messages.map(m => {
        const mine = m.author_role === viewer;
        return (
          <li key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-xl px-4 py-3 text-sm ${mine ? "bg-navy-800 text-white" : "bg-white border border-ink-200"}`}>
              <div className={`text-[11px] font-bold mb-1 ${mine ? "text-white/70" : "text-ink-500"}`}>
                {m.author_role === "support" ? "Tweekart support" : viewer === "support" ? "Customer" : "You"} · {when(m.created_at)}
              </div>
              <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
