import Link from "next/link";
import { Mail, Phone, Wallet, BarChart2, Clock } from "lucide-react";
import { rupees } from "@/lib/format";
import { requireB2BUser } from "@/features/b2b/auth";
import { getDashboardSummary } from "@/features/b2b/portal";

export const dynamic = "force-dynamic";

export default async function B2BDashboardPage() {
  const auth = await requireB2BUser();
  if (!auth.ok) return null;
  const data = await getDashboardSummary(auth.userId);

  return (
    <div className="space-y-6">
      <header>
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-b2b-500">B2B account</div>
        <h1 className="font-display font-extrabold text-3xl tracking-tight mt-1">Buyer's dashboard</h1>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Kpi icon={Wallet} label="Spend this month" value={rupees(data.spend_month)} />
        <Kpi icon={BarChart2} label="Spend this quarter" value={rupees(data.spend_quarter)} />
        <Kpi icon={Clock} label="Pending verification" value={`${data.pending_orders.length} orders`} />
      </section>

      <section className="grid md:grid-cols-2 gap-5">
        <div className="bg-white border border-ink-200 rounded-xl p-5">
          <h2 className="font-display font-extrabold text-base flex items-center gap-2">
            <Clock size={18} strokeWidth={1.75} className="text-warning-700" />
            Awaiting payment verification
          </h2>
          {data.pending_orders.length === 0 ? (
            <p className="text-sm text-ink-500 mt-3">No orders waiting on verification.</p>
          ) : (
            <ul className="divide-y divide-ink-100 mt-3">
              {data.pending_orders.map(o => (
                <li key={o.id} className="py-2.5 flex justify-between items-center text-sm">
                  <Link
                    href={`/b2b/orders/${o.id}/submitted`}
                    className="font-mono text-[12px] text-ink-700 hover:text-b2b-500"
                  >
                    {o.order_no}
                  </Link>
                  <div
                    className="font-bold"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {rupees(o.total)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white border border-ink-200 rounded-xl p-5">
          <h2 className="font-display font-extrabold text-base">Account manager</h2>
          <p className="text-[13px] text-ink-600 mt-1">
            Your dedicated B2B contact. Reach out for tier negotiation, quotes, or escalations.
          </p>
          <div className="mt-3 space-y-2 text-sm">
            <div className="font-bold">{data.manager.name}</div>
            <a href={`mailto:${data.manager.email}`} className="flex items-center gap-2 text-ink-700 hover:text-b2b-500">
              <Mail size={14} strokeWidth={1.75} /> {data.manager.email}
            </a>
            <a href={`tel:${data.manager.phone}`} className="flex items-center gap-2 text-ink-700 hover:text-b2b-500">
              <Phone size={14} strokeWidth={1.75} /> {data.manager.phone}
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}

function Kpi({
  icon: Icon,
  label,
  value
}: {
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
  label: string;
  value: string;
}) {
  return (
    <div className="bg-white border border-ink-200 rounded-xl p-5">
      <div className="flex items-center gap-2 text-ink-600 text-[12px] font-bold uppercase tracking-wider">
        <Icon size={14} strokeWidth={1.75} />
        {label}
      </div>
      <div
        className="font-display font-extrabold text-3xl tracking-tight mt-2 text-b2b-500"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {value}
      </div>
    </div>
  );
}
