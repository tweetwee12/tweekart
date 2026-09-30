import Link from "next/link";
import { LifeBuoy, Plus } from "lucide-react";
import { getAuthUserId } from "@/features/cart/server";
import { listUserTickets, TICKET_TOPIC_LABEL } from "@/features/support/server";
import { StatusChip, when } from "@/features/support/components/SupportUi";

export const dynamic = "force-dynamic";

export default async function SupportListPage() {
  const userId = await getAuthUserId();
  if (!userId) return null;
  const tickets = await listUserTickets(userId);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Help & support</h1>
          <p className="text-sm text-ink-600 mt-1">Your requests to Tweekart support. We reply within 24 hours.</p>
        </div>
        <Link
          href="/account/support/new"
          className="h-10 px-4 inline-flex items-center gap-1.5 rounded-md bg-orange-500 text-white text-sm font-bold hover:bg-orange-600"
        >
          <Plus size={16} /> New request
        </Link>
      </header>

      {tickets.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-600">
          <LifeBuoy size={28} strokeWidth={1.5} className="mx-auto text-ink-400 mb-2" />
          No support requests yet. For a problem with an order, open the order and choose{" "}
          <b>Help with this order</b> — it attaches the order for you.
          <div className="mt-3">
            <Link href="/account/orders" className="font-semibold text-orange-600 hover:text-orange-700">Go to my orders</Link>
          </div>
        </div>
      ) : (
        <ul className="bg-white border border-ink-200 rounded-xl divide-y divide-ink-100">
          {tickets.map(t => (
            <li key={t.id}>
              <Link href={`/account/support/${t.id}`} className="block p-4 hover:bg-ink-50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[12px] font-bold text-ink-600">{t.case_no}</span>
                  <StatusChip status={t.status} escalated={t.escalated} />
                </div>
                <div className="font-semibold text-sm mt-1">{t.subject}</div>
                <div className="text-[12px] text-ink-500 mt-0.5">
                  {TICKET_TOPIC_LABEL[t.topic]}
                  {t.order_no ? ` · order ${t.order_no}` : ""} · updated {when(t.updated_at)}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
