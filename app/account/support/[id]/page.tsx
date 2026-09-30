import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getAuthUserId } from "@/features/cart/server";
import { getUserTicket, TICKET_TOPIC_LABEL } from "@/features/support/server";
import { StatusChip, Thread, when } from "@/features/support/components/SupportUi";
import { TicketReply } from "@/features/support/components/TicketReply";

export const dynamic = "force-dynamic";

export default async function SupportTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return null;
  const { id } = await params;
  const t = await getUserTicket(userId, id);
  if (!t) notFound();

  const overdue = !t.first_responded_at && new Date(t.first_response_due_at).getTime() < Date.now();
  const closed = t.status === "resolved" || t.status === "closed";

  return (
    <div className="space-y-5">
      <Link href="/account/support" className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink-600 hover:text-orange-600">
        <ArrowLeft size={14} strokeWidth={2} /> Help & support
      </Link>
      <header className="bg-white border border-ink-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-sm font-bold">{t.case_no}</span>
          <StatusChip status={t.status} escalated={t.escalated} />
        </div>
        <h1 className="font-display font-extrabold text-xl mt-1">{t.subject}</h1>
        <p className="text-[13px] text-ink-500 mt-1">
          {TICKET_TOPIC_LABEL[t.topic]}
          {t.order_id && t.order_no ? (
            <>
              {" · order "}
              <Link href={`/account/orders/${t.order_id}`} className="font-semibold text-orange-600 hover:text-orange-700">
                {t.order_no}
              </Link>
            </>
          ) : null}
          {" · opened "}
          {when(t.created_at)}
        </p>
        <p className="text-[13px] text-ink-600 mt-2">
          {t.first_responded_at
            ? `First reply ${when(t.first_responded_at)}.`
            : overdue
              ? "We haven't replied yet, and it's past our 24-hour target — you can escalate below."
              : `We aim to reply by ${when(t.first_response_due_at)}.`}
        </p>
      </header>

      <Thread messages={t.messages} viewer="customer" />

      <TicketReply ticketId={t.id} mode="customer" canEscalate={overdue && !t.escalated && !closed} closed={closed} />
    </div>
  );
}
