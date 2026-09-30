import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getAdminTicket, TICKET_TOPIC_LABEL } from "@/features/support/server";
import { StatusChip, Thread, when } from "@/features/support/components/SupportUi";
import { TicketReply } from "@/features/support/components/TicketReply";

export const dynamic = "force-dynamic";

export default async function AdminSupportTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await getAdminTicket(id);
  if (!t) notFound();

  return (
    <div className="space-y-5 max-w-3xl">
      <Link href="/admin/support" className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink-600 hover:text-orange-600">
        <ArrowLeft size={14} strokeWidth={2} /> Support
      </Link>
      <header className="bg-white border border-ink-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-sm font-bold">{t.case_no}</span>
          <StatusChip status={t.status} escalated={t.escalated} admin />
        </div>
        <h1 className="font-display font-extrabold text-xl mt-1">{t.subject}</h1>
        <p className="text-[13px] text-ink-500 mt-1">
          {t.user_email ?? "—"} · {TICKET_TOPIC_LABEL[t.topic]}
          {t.order_id && t.order_no ? (
            <>
              {" · "}
              <Link href={`/admin/orders/${t.order_id}`} className="font-semibold text-orange-600 hover:text-orange-700">
                {t.order_no}
              </Link>
            </>
          ) : null}
          {" · opened "}
          {when(t.created_at)}
        </p>
        <p className="text-[13px] text-ink-600 mt-1">
          {t.first_responded_at ? `First replied ${when(t.first_responded_at)}` : `Reply due ${when(t.first_response_due_at)}`}
        </p>
      </header>
      <Thread messages={t.messages} viewer="support" />
      <TicketReply ticketId={t.id} mode="support" />
    </div>
  );
}
