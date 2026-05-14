import Link from "next/link";
import { AlertTriangle, Boxes, IndianRupee, Receipt } from "lucide-react";
import { requireSeller } from "@/features/seller/auth";
import { getDashboardSummary } from "@/features/seller/server";
import { rupees } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function SellerDashboard() {
  const auth = await requireSeller();
  if (!auth.ok) return null; // layout handles redirects
  const data = await getDashboardSummary(auth.userId);

  return (
    <div className="space-y-5">
      <h1 className="font-display font-extrabold text-3xl tracking-tight">Seller's last 30 days</h1>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <KpiCard icon={IndianRupee} label="Net revenue · 30 days" value={rupees(data.revenue_30d)} />
        <KpiCard icon={Receipt} label="Orders today" value={data.orders_today.toLocaleString("en-IN")} />
        <KpiCard icon={Boxes} label="Pending payouts" value={rupees(data.pending_payouts)} />
      </section>

      {data.recent_rejections.length > 0 && (
        <section className="bg-danger-50 border border-danger-100 rounded-xl p-5">
          <h2 className="font-display font-extrabold text-base text-danger-700 flex items-center gap-2">
            <AlertTriangle size={18} strokeWidth={1.75} />
            Recent listing rejections
          </h2>
          <ul className="mt-3 space-y-2">
            {data.recent_rejections.map(r => (
              <li key={r.id} className="bg-white rounded-md p-3 flex gap-3 items-start">
                <div className="flex-1">
                  <Link
                    href={`/seller/products/${r.id}`}
                    className="font-bold text-sm hover:text-orange-600"
                  >
                    {r.name}
                  </Link>
                  <p className="text-[13px] text-ink-700 mt-0.5">{r.rejection_reason}</p>
                  <p className="text-[12px] text-ink-500 mt-0.5">
                    Rejected {new Date(r.rejected_at).toLocaleDateString("en-IN")}
                  </p>
                </div>
                <Link
                  href={`/seller/products/${r.id}`}
                  className="text-[13px] font-bold text-orange-600 hover:text-orange-700"
                >
                  Edit & resubmit →
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.low_stock.length > 0 && (
        <section className="bg-white border border-ink-200 rounded-xl p-5">
          <h2 className="font-display font-extrabold text-base flex items-center gap-2 text-warning-700">
            <AlertTriangle size={18} strokeWidth={1.75} />
            Low stock alerts
          </h2>
          <ul className="mt-3 divide-y divide-ink-100">
            {data.low_stock.map(p => (
              <li key={p.id} className="flex justify-between items-center py-2.5 text-sm">
                <Link href={`/seller/products/${p.id}`} className="font-semibold hover:text-orange-600">
                  {p.name}
                </Link>
                <span
                  className="text-warning-700 font-bold"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  Only {p.stock} left
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.recent_rejections.length === 0 && data.low_stock.length === 0 && (
        <section className="bg-white border border-ink-200 rounded-xl p-8 text-center text-ink-500 text-sm">
          Nothing needs your attention. All listings are in good shape.
        </section>
      )}
    </div>
  );
}

function KpiCard({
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
        className="font-display font-extrabold text-3xl tracking-tight mt-2 text-navy-800"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {value}
      </div>
    </div>
  );
}
