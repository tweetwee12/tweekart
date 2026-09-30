import Link from "next/link";
import { listAdminTickets, TICKET_TOPIC_LABEL } from "@/features/support/server";
import { StatusChip, when } from "@/features/support/components/SupportUi";

export const dynamic = "force-dynamic";

const FILTERS = [
  { id: "active", label: "Needs attention" },
  { id: "escalated", label: "Escalated" },
  { id: "all", label: "All" }
] as const;

export default async function AdminSupportPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const sp = await searchParams;
  const filter = FILTERS.some(f => f.id === sp.filter) ? (sp.filter as (typeof FILTERS)[number]["id"]) : "active";
  const tickets = await listAdminTickets(filter);
  const now = Date.now();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Support</h1>
        <p className="text-sm text-ink-600 mt-1">Customer requests. First reply target: 24 hours.</p>
      </div>
      <nav className="flex gap-2">
        {FILTERS.map(f => (
          <Link
            key={f.id}
            href={`/admin/support?filter=${f.id}`}
            className={`h-9 px-3 inline-flex items-center rounded-md text-sm font-semibold border ${
              f.id === filter ? "bg-navy-800 text-white border-navy-800" : "border-ink-300 text-ink-700 hover:bg-ink-100"
            }`}
          >
            {f.label}
          </Link>
        ))}
      </nav>

      {tickets.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-600">Nothing here.</div>
      ) : (
        <ul className="bg-white border border-ink-200 rounded-xl divide-y divide-ink-100">
          {tickets.map(t => {
            const overdue = !t.first_responded_at && new Date(t.first_response_due_at).getTime() < now;
            return (
              <li key={t.id}>
                <Link href={`/admin/support/${t.id}`} className="block p-4 hover:bg-ink-50">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[12px] font-bold text-ink-600">{t.case_no}</span>
                    <span className="inline-flex items-center gap-2">
                      {overdue && <span className="text-[11px] font-bold text-danger-700">REPLY OVERDUE</span>}
                      <StatusChip status={t.status} escalated={t.escalated} admin />
                    </span>
                  </div>
                  <div className="font-semibold text-sm mt-1">{t.subject}</div>
                  <div className="text-[12px] text-ink-500 mt-0.5">
                    {t.user_email ?? "—"} · {TICKET_TOPIC_LABEL[t.topic]}
                    {t.order_no ? ` · ${t.order_no}` : ""} · updated {when(t.updated_at)}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
