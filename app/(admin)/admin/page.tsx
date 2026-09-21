import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  IndianRupee,
  PackageCheck,
  ShoppingCart,
  Truck
} from "lucide-react";
import { getAdminDashboard } from "@/features/admin/server";
import { PageHeader } from "@/components/panel/PageHeader";
import { DeltaChip, StatCard } from "@/components/panel/StatCard";
import { rupees } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  const data = await getAdminDashboard();
  const { revenue, orders, alerts } = data;

  const ALERTS = [
    { href: "/admin/products?status=pending", count: alerts.products_pending, label: "Products pending review" },
    { href: "/admin/sellers", count: alerts.seller_applications_pending, label: "Seller applications pending" },
    { href: "/admin/b2b?status=pending", count: alerts.b2b_applications_pending, label: "B2B applications pending" },
    { href: "/admin/finance", count: alerts.b2b_awaiting_verification, label: "B2B orders awaiting payment approval" },
    { href: "/admin/reviews?status=pending", count: alerts.reviews_pending, label: "Reviews pending moderation" },
    { href: "/admin/returns?status=requested", count: alerts.returns_requested, label: "Returns awaiting decision" }
  ];
  const openAlerts = ALERTS.filter(a => a.count > 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Overview"
        title="Dashboard"
        description="Paid revenue, live orders, and everything waiting on an admin decision."
        actions={
          <>
            <Link
              href="/admin/orders"
              className="h-10 px-4 inline-flex items-center gap-2 rounded-md border border-ink-200 bg-white text-sm font-bold text-ink-700 hover:bg-ink-100"
            >
              <Truck size={16} strokeWidth={1.75} />
              Orders
            </Link>
            <Link
              href="/admin/products?status=pending"
              className="h-10 px-4 inline-flex items-center gap-2 rounded-md bg-orange-500 text-sm font-bold text-white hover:bg-orange-600 shadow-orange"
            >
              <PackageCheck size={16} strokeWidth={2} />
              Review products
            </Link>
          </>
        }
      />

      {/* Money first, and only money that has actually been paid — the figure an
          admin is asked for is never "orders placed multiplied by hope". */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        <StatCard
          icon={IndianRupee}
          tone="success"
          label="Revenue today"
          value={rupees(revenue.today.current)}
          delta={<DeltaChip pct={revenue.today.change_pct} />}
          sub={`${rupees(revenue.today.previous)} yesterday`}
        />
        <StatCard
          icon={IndianRupee}
          tone="success"
          label="Revenue this week"
          value={rupees(revenue.week.current)}
          delta={<DeltaChip pct={revenue.week.change_pct} />}
          sub={`${rupees(revenue.week.previous)} the week before`}
          spark={revenue.week_series}
        />
        <StatCard
          icon={IndianRupee}
          tone="success"
          label="Revenue this month"
          value={rupees(revenue.month.current)}
          delta={<DeltaChip pct={revenue.month.change_pct} />}
          sub={`${rupees(revenue.month.previous)} all of last month`}
        />
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        <StatCard
          icon={ShoppingCart}
          label="Orders placed"
          value={orders.placed.toLocaleString("en-IN")}
          sub="Waiting for a seller to accept"
        />
        <StatCard
          icon={PackageCheck}
          tone="info"
          label="Orders confirmed"
          value={orders.confirmed.toLocaleString("en-IN")}
          sub="Accepted, not yet shipped"
        />
        <StatCard
          icon={Clock}
          tone="warning"
          label="Awaiting payment"
          value={orders.awaiting_payment.toLocaleString("en-IN")}
          sub="Expire on their own once the window passes"
        />
      </section>

      <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
        <header className="px-5 py-3.5 border-b border-ink-100 flex items-center justify-between gap-3">
          <h2 className="font-display font-extrabold text-base flex items-center gap-2">
            <AlertTriangle size={17} strokeWidth={1.75} className="text-warning-700" />
            Operational alerts
          </h2>
          <span className="text-[12px] font-bold text-ink-500">
            {openAlerts.length} of {ALERTS.length} need attention
          </span>
        </header>

        {/* Queues that are clear are still listed, greyed: an admin scanning
            this panel needs to see that a queue was checked, not guess whether
            it is empty or simply missing. */}
        <ul className="divide-y divide-ink-100">
          {ALERTS.map(({ href, count, label }) => (
            <li key={href}>
              <Link
                href={href}
                className="flex items-center gap-3 px-5 py-3 hover:bg-[var(--bg-page)] transition-colors"
              >
                <span
                  className={`w-10 h-10 shrink-0 rounded-lg grid place-items-center font-display font-extrabold text-[15px] ${
                    count > 0 ? "bg-warning-50 text-warning-700" : "bg-ink-100 text-ink-400"
                  }`}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {count > 0 ? count : <CheckCircle2 size={17} strokeWidth={1.75} />}
                </span>
                <span
                  className={`text-sm font-semibold min-w-0 flex-1 ${count > 0 ? "text-ink-900" : "text-ink-500"}`}
                >
                  {label}
                </span>
                <ChevronRight size={16} strokeWidth={2} className="shrink-0 text-ink-400" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
