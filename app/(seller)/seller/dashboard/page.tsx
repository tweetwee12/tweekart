import Link from "next/link";
import {
  AlertTriangle,
  Boxes,
  Eye,
  IndianRupee,
  MousePointerClick,
  Percent,
  Receipt,
  Users,
  Wallet
} from "lucide-react";
import { requireSeller } from "@/features/seller/auth";
import { countProductsMissingPackage, getDashboardSummary } from "@/features/seller/server";
import { getSellerGstStatus } from "@/features/seller/gst";
import { PackageSizeBanner } from "@/features/seller/components/PackageSizeBanner";
import { GstVerificationBanner } from "@/features/seller/components/GstVerificationBanner";
import { getSellerGstAlerts } from "@/features/seller/gstAlerts";
import { SellerGstAlerts } from "@/features/seller/components/SellerGstAlerts";
import { getSellerDashboardMetrics } from "@/features/seller/dashboard";
import {
  DASHBOARD_RANGES,
  DASHBOARD_RANGE_LABELS,
  DASHBOARD_RANGE_PREVIOUS,
  isDashboardRange,
  type DashboardRange
} from "@/features/seller/types";
import { MetricCard } from "@/features/seller/components/MetricCard";
import { TrafficChart } from "@/features/seller/components/TrafficChart";
import { PageHeader } from "@/components/panel/PageHeader";
import { rupees } from "@/lib/format";

export const dynamic = "force-dynamic";

const num = (n: number) => n.toLocaleString("en-IN");

export default async function SellerDashboard({
  searchParams
}: {
  // The range lives in the URL rather than component state so it survives a
  // refresh, can be bookmarked, and renders on the server with no loading flash.
  searchParams: Promise<{ range?: string }>;
}) {
  const auth = await requireSeller();
  if (!auth.ok) return null; // layout handles redirects
  const { range: rangeParam } = await searchParams;
  const range: DashboardRange = isDashboardRange(rangeParam) ? rangeParam : "7d";

  const [summary, metrics, missingPackages, gstStatus, gstAlerts] = await Promise.all([
    getDashboardSummary(auth.userId),
    getSellerDashboardMetrics(auth.userId, range),
    countProductsMissingPackage(auth.userId),
    getSellerGstStatus(auth.userId),
    getSellerGstAlerts(auth.userId)
  ]);
  const previousLabel = `vs ${DASHBOARD_RANGE_PREVIOUS[range]}`;
  const needsAttention = summary.recent_rejections.length > 0 || summary.low_stock.length > 0;
  // The cards' sparklines come off the same series the chart below draws, so
  // the shape beside a figure and the shape under it can never disagree.
  const spark = {
    views: metrics.series.map(p => p.views),
    clicks: metrics.series.map(p => p.clicks),
    orders: metrics.series.map(p => p.orders)
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Overview"
        title="Dashboard"
        description={`How many people saw your listings, opened them, and bought — measured against the ${DASHBOARD_RANGE_PREVIOUS[range]}.`}
        actions={
          <nav aria-label="Date range" className="inline-flex rounded-md border border-ink-200 bg-white p-1 gap-1">
            {DASHBOARD_RANGES.map(r => (
              <Link
                key={r}
                href={`/seller/dashboard?range=${r}`}
                scroll={false}
                aria-current={r === range ? "page" : undefined}
                className={`h-8 px-3 inline-flex items-center rounded text-[13px] font-bold ${
                  r === range ? "bg-navy-800 text-white" : "text-ink-600 hover:bg-ink-100"
                }`}
              >
                {DASHBOARD_RANGE_LABELS[r]}
              </Link>
            ))}
          </nav>
        }
      />

      {/* Above the package banner: an unverified GSTIN is an identity gap on
          the account itself, where a missing package size is a per-listing
          fix. */}
      <GstVerificationBanner status={gstStatus} />

      <PackageSizeBanner count={missingPackages} />

      <SellerGstAlerts alerts={gstAlerts} />

      {metrics.traffic_unavailable && (
        <div className="bg-warning-50 rounded-xl px-4 py-3 text-sm text-warning-700 font-semibold">
          View and click counting is not switched on yet, so those figures read zero. Sales figures below are
          unaffected.
        </div>
      )}

      {/* Traffic first: it is the half of the funnel a seller could not see
          anywhere else. Sales already have a home in Reports and Payments. */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          icon={Eye}
          label="Views"
          value={num(metrics.views.current)}
          metric={metrics.views}
          previousLabel={previousLabel}
          spark={spark.views}
        />
        <MetricCard
          icon={MousePointerClick}
          label="Clicks"
          value={num(metrics.clicks.current)}
          metric={metrics.clicks}
          previousLabel={previousLabel}
          spark={spark.clicks}
        />
        <MetricCard
          icon={Users}
          label="Unique visitors"
          value={num(metrics.viewers.current)}
          metric={metrics.viewers}
          previousLabel={previousLabel}
        />
        <MetricCard
          icon={Percent}
          tone="info"
          label="Conversion"
          value={metrics.conversion_pct == null ? "—" : `${metrics.conversion_pct}%`}
          previousLabel={previousLabel}
          hint={
            metrics.conversion_pct == null
              ? "Needs views before this can be worked out."
              : `${num(metrics.orders.current)} orders from ${num(metrics.views.current)} views`
          }
        />
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          icon={Receipt}
          label="Orders"
          value={num(metrics.orders.current)}
          metric={metrics.orders}
          previousLabel={previousLabel}
          spark={spark.orders}
        />
        <MetricCard
          icon={Boxes}
          label="Units sold"
          value={num(metrics.units.current)}
          metric={metrics.units}
          previousLabel={previousLabel}
        />
        <MetricCard
          icon={IndianRupee}
          tone="success"
          label="Net revenue"
          value={rupees(metrics.revenue.current)}
          metric={metrics.revenue}
          previousLabel={previousLabel}
          formatPrevious={rupees}
        />
        <MetricCard
          icon={Wallet}
          tone="success"
          label="Balance to be paid"
          value={rupees(summary.pending_payouts)}
          previousLabel={previousLabel}
          hint="Earned and not yet transferred — your Payments balance. Money still in a return window is on Payments. Not affected by the range."
        />
      </section>

      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base mb-4">
          Traffic and orders · {DASHBOARD_RANGE_LABELS[range].toLowerCase()}
        </h2>
        <TrafficChart series={metrics.series} bucket={metrics.bucket} />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
          <header className="px-5 py-3 border-b border-ink-100">
            <h2 className="font-display font-extrabold text-base">Most viewed listings</h2>
          </header>
          {metrics.top_products.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-ink-500">
              No listing views in this period yet.
            </p>
          ) : (
            <ul className="divide-y divide-ink-100">
              {metrics.top_products.map(p => (
                <li key={p.product_id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <Link
                    href={`/products/${p.slug}`}
                    prefetch={false}
                    className="font-semibold text-sm hover:text-orange-600 min-w-0 truncate"
                  >
                    {p.name}
                  </Link>
                  <span className="text-[13px] text-ink-600 shrink-0 tabular-nums">
                    {num(p.views)} view{p.views === 1 ? "" : "s"} · {num(p.clicks)} click
                    {p.clicks === 1 ? "" : "s"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
          <header className="px-5 py-3 border-b border-ink-100">
            <h2 className="font-display font-extrabold text-base">Needs your attention</h2>
          </header>
          {!needsAttention ? (
            <p className="px-5 py-8 text-center text-sm text-ink-500">
              Nothing needs your attention. All listings are in good shape.
            </p>
          ) : (
            <div className="divide-y divide-ink-100">
              {summary.recent_rejections.map(r => (
                <div key={r.id} className="px-5 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <Link href={`/seller/products/${r.id}`} className="font-semibold text-sm hover:text-orange-600">
                      {r.name}
                    </Link>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-pill bg-danger-50 text-danger-700 shrink-0">
                      Rejected
                    </span>
                  </div>
                  <p className="text-[13px] text-ink-700 mt-0.5">{r.rejection_reason}</p>
                  <Link
                    href={`/seller/products/${r.id}`}
                    className="text-[13px] font-bold text-orange-600 hover:text-orange-700"
                  >
                    Edit &amp; resubmit →
                  </Link>
                </div>
              ))}
              {summary.low_stock.map(p => (
                <div key={p.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  {/* Inventory, not the full edit form: a full edit sends a live
                      listing back to review just to restock it. */}
                  <Link
                    href="/seller/inventory"
                    className="font-semibold text-sm hover:text-orange-600 min-w-0 truncate"
                  >
                    {p.name}
                  </Link>
                  {/* Zero is not "only 0 left" — it is sold out, and it is a
                      harder problem than a thin shelf, so it reads as danger. */}
                  <span
                    className={`font-bold text-[13px] shrink-0 tabular-nums ${
                      p.stock === 0 ? "text-danger-700" : "text-warning-700"
                    }`}
                  >
                    <AlertTriangle size={13} strokeWidth={2} className="inline mr-1 -mt-0.5" />
                    {p.stock === 0 ? "Out of stock" : `Only ${p.stock} left`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
