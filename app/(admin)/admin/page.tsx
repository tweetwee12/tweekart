import Link from "next/link";
import { AlertTriangle, IndianRupee, ShoppingCart, Clock, type LucideIcon } from "lucide-react";
import { getAdminDashboard } from "@/features/admin/server";
import { rupees } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  const data = await getAdminDashboard();

  return (
    <div className="space-y-6">
      <h1 className="font-display font-extrabold text-3xl tracking-tight">Admin&apos;s overview</h1>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Kpi icon={IndianRupee} label="Revenue today" value={rupees(data.revenue.today)} />
        <Kpi icon={IndianRupee} label="Revenue this week" value={rupees(data.revenue.week)} />
        <Kpi icon={IndianRupee} label="Revenue this month" value={rupees(data.revenue.month)} />
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Kpi icon={ShoppingCart} label="Orders placed" value={data.orders.placed.toLocaleString("en-IN")} />
        <Kpi icon={ShoppingCart} label="Orders confirmed" value={data.orders.confirmed.toLocaleString("en-IN")} />
        <Kpi icon={Clock} label="Awaiting payment" value={data.orders.awaiting_payment.toLocaleString("en-IN")} tone="warn" />
      </section>

      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base flex items-center gap-2">
          <AlertTriangle size={18} strokeWidth={1.75} className="text-warning-700" />
          Operational alerts
        </h2>
        <ul className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-3">
          <Alert
            href="/admin/products?status=pending"
            count={data.alerts.products_pending}
            label="Products pending review"
          />
          <Alert
            href="/admin/sellers"
            count={data.alerts.seller_applications_pending}
            label="Seller applications pending"
          />
          <Alert
            href="/admin/b2b?status=pending"
            count={data.alerts.b2b_applications_pending}
            label="B2B applications pending"
          />
          <Alert
            href="/admin/finance"
            count={data.alerts.b2b_awaiting_verification}
            label="B2B orders awaiting payment approval"
          />
          <Alert
            href="/admin/reviews?status=pending"
            count={data.alerts.reviews_pending}
            label="Reviews pending moderation"
          />
          <Alert
            href="/admin/returns?status=requested"
            count={data.alerts.returns_requested}
            label="Returns awaiting decision"
          />
        </ul>
      </section>
    </div>
  );
}

function Kpi({
  icon: Icon,
  label,
  value,
  tone
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  tone?: "warn";
}) {
  return (
    <div className="bg-white border border-ink-200 rounded-xl p-5">
      <div className="flex items-center gap-2 text-ink-600 text-[12px] font-bold uppercase tracking-wider">
        <Icon size={14} strokeWidth={1.75} />
        {label}
      </div>
      <div
        className={`font-display font-extrabold text-3xl tracking-tight mt-2 ${tone === "warn" ? "text-warning-700" : "text-navy-800"}`}
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {value}
      </div>
    </div>
  );
}

function Alert({ href, count, label }: { href: string; count: number; label: string }) {
  return (
    <Link
      href={href}
      className={`block rounded-md p-3 border ${
        count > 0 ? "bg-warning-50 border-warning-100" : "bg-ink-100 border-ink-100"
      } hover:shadow-sm transition-shadow`}
    >
      <div
        className={`font-display font-extrabold text-2xl ${count > 0 ? "text-warning-700" : "text-ink-500"}`}
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {count}
      </div>
      <div className="text-[13px] text-ink-700 mt-0.5">{label}</div>
    </Link>
  );
}
