import { Suspense } from "react";
import Link from "next/link";
import {
  Briefcase,
  Calculator,
  Download,
  IndianRupee,
  Package,
  Percent,
  RotateCcw,
  ShoppingBag,
  ShoppingCart,
  Store,
  Ticket
} from "lucide-react";
import { PageHeader } from "@/components/panel/PageHeader";
import { DeltaChip, StatCard } from "@/components/panel/StatCard";
import {
  getCategoryPerformance,
  getSalesFilterOptions,
  getSalesOverview,
  getSalesTrend,
  listAgentSales,
  listProductPerformance,
  listSalesTransactions,
  listSellerSales,
  type SalesFilterOptions,
  type SalesOverview
} from "@/features/admin/server/sales";
import { PAGE_SIZE, SALES_TABS, daysBetween, salesHref, type SalesGrain, type SalesQuery, parseSalesQuery, type RawParams } from "@/features/admin/sales-query";
import { AgentSalesTable } from "@/features/admin/components/sales/AgentSalesTable";
import { CategoryTree } from "@/features/admin/components/sales/CategoryTree";
import { ProductPerformanceTable } from "@/features/admin/components/sales/ProductPerformanceTable";
import { ChannelSplitChart, SalesTrendChart } from "@/features/admin/components/sales/SalesCharts";
import { SalesControls } from "@/features/admin/components/sales/SalesControls";
import { SectionError } from "@/features/admin/components/sales/SectionError";
import { SellerSalesTable } from "@/features/admin/components/sales/SellerSalesTable";
import { TransactionsTable } from "@/features/admin/components/sales/TransactionsTable";
import { ExecutionSheetTable } from "@/features/admin/components/sales/ExecutionSheetTable";
import { executionTotals, listSalesExecution } from "@/features/admin/server/sales-execution";
import { count, fmtDay, money, pctChange } from "@/features/admin/components/sales/format";
import { EmptyState, Figure, KpiSkeleton, Panel, PanelSkeleton } from "@/features/admin/components/sales/ui";

export const dynamic = "force-dynamic";

/**
 * Admin → Sales: commercial reporting — GMV, net sales, commission, seller
 * earnings, discounts, refunds and product performance — next to Orders
 * (fulfilment) and Finance (money movement). Every figure is aggregated in
 * Postgres from each order's frozen financial values (migration 097); the page
 * holds no data of its own and computes nothing in the browser. The admin
 * layout has already run requireAdmin().
 */
export default async function AdminSalesPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const q = parseSalesQuery(await searchParams);
  const key = salesHref(q);
  let options: SalesFilterOptions = { sellers: [], categories: [], brands: [] };
  try {
    options = await getSalesFilterOptions();
  } catch (e) {
    console.error("admin_sales_filter_options_failed", e);
  }
  const days = daysBetween(q.fromDate, q.toDate) + 1;
  const exportHref = salesHref({ ...q, page: 1 }, { page: undefined }, "/api/admin/sales/export");

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Commerce"
        title="Sales Management"
        description="Track marketplace sales, revenue, commissions, seller earnings and product performance."
        actions={
          <a
            href={exportHref}
            className="h-10 px-4 inline-flex items-center gap-2 rounded-md border border-ink-200 bg-white text-sm font-bold text-ink-700 hover:bg-ink-100"
          >
            <Download size={16} strokeWidth={1.75} />
            Export report
          </a>
        }
      />

      {/* Keyed so the inputs reset to the URL after navigation (back button included). */}
      <SalesControls key={`controls:${key}`} query={q} options={options} />

      <p className="text-[12px] text-ink-500 -mt-1">
        {q.fromDate === q.toDate ? fmtDay(q.fromDate) : `${fmtDay(q.fromDate)} – ${fmtDay(q.toDate)}`} · India time · changes are
        against the previous {days === 1 ? "day" : `${days} days`}. Export downloads the current tab as CSV.
      </p>

      <nav className="-mx-4 px-4 md:mx-0 md:px-0 overflow-x-auto" aria-label="Sales sections">
        <div className="flex gap-1 border-b border-ink-200 min-w-max">
          {SALES_TABS.map(t => {
            const on = q.tab === t.value;
            return (
              <Link
                key={t.value}
                href={
                  t.value === "execution"
                    ? salesHref(q, { tab: undefined, page: undefined }, "/admin/sales/execution")
                    : salesHref(q, { tab: t.value === "overview" ? undefined : t.value, page: undefined })
                }
                scroll={false}
                aria-current={on ? "page" : undefined}
                className={`h-10 px-3.5 inline-flex items-center text-[13px] font-bold border-b-2 -mb-px whitespace-nowrap ${
                  on ? "border-navy-800 text-navy-800" : "border-transparent text-ink-500 hover:text-ink-900"
                }`}
              >
                {t.label}
              </Link>
            );
          })}
        </div>
      </nav>

      <Suspense key={key} fallback={<TabSkeleton tab={q.tab} />}>
        <TabContent q={q} />
      </Suspense>
    </div>
  );
}

function TabSkeleton({ tab }: { tab: SalesQuery["tab"] }) {
  if (tab === "overview") {
    return (
      <div className="space-y-5">
        <KpiSkeleton cards={11} />
        <PanelSkeleton title="Sales trend" rows={5} />
      </div>
    );
  }
  return <PanelSkeleton title={SALES_TABS.find(t => t.value === tab)?.label ?? "Sales"} rows={8} />;
}

async function TabContent({ q }: { q: SalesQuery }) {
  switch (q.tab) {
    case "transactions":
      return <TransactionsSection q={q} />;
    case "execution":
      return <ExecutionSection q={q} />;
    case "sellers":
      return <SellersSection q={q} />;
    case "products":
      return <ProductsSection q={q} />;
    case "categories":
      return <CategoriesSection q={q} />;
    case "b2b":
      return <ChannelsSection q={q} />;
    case "agents":
      return <AgentsSection q={q} />;
    default:
      return (
        <div className="space-y-5">
          <KpiSection q={q} />
          <Suspense fallback={<PanelSkeleton title="Sales trend" rows={5} />}>
            <TrendSection q={q} />
          </Suspense>
          <Suspense fallback={<PanelSkeleton title="Top sellers and products" rows={5} />}>
            <TopSection q={q} />
          </Suspense>
        </div>
      );
  }
}

// --- Overview ---------------------------------------------------------------

async function KpiSection({ q }: { q: SalesQuery }) {
  let data: Awaited<ReturnType<typeof getSalesOverview>>;
  try {
    data = await getSalesOverview(q);
  } catch (e) {
    console.error("admin_sales_overview_failed", e);
    return <SectionError title="Sales figures" />;
  }
  const { current: c, previous: p, previousDays } = data;
  const vs = `vs ${previousDays === 1 ? "previous day" : `previous ${previousDays} days`}`;
  const d = (cur: number, prev: number, lowerIsBetter = false) => <DeltaChip pct={pctChange(cur, prev)} lowerIsBetter={lowerIsBetter} />;
  const aov = c.orders ? c.gross / c.orders : 0;
  const aovPrev = p.orders ? p.gross / p.orders : 0;
  const listNote = c.b2c.list_recorded + c.b2b.list_recorded;

  return (
    <div className="space-y-3">
      {c.orders === 0 && c.cancelled_orders === 0 && (
        <div className="bg-white border border-ink-200 rounded-xl">
          <EmptyState />
        </div>
      )}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard icon={IndianRupee} tone="success" label="Gross sales (GMV)" value={money(c.gross)} delta={d(c.gross, p.gross)} sub={`${money(p.gross)} ${vs}`} />
        <StatCard icon={IndianRupee} tone="success" label="Net sales" value={money(c.net)} delta={d(c.net, p.net)} sub="After coupon discounts and refunds" />
        <StatCard icon={ShoppingCart} label="Total orders" value={count(c.orders)} delta={d(c.orders, p.orders)} sub={c.cancelled_orders ? `${count(c.cancelled_orders)} cancelled, not counted` : vs} />
        <StatCard icon={Package} label="Units sold" value={count(c.units)} delta={d(c.units, p.units)} sub={c.refunded_units ? `${count(c.refunded_units)} refunded` : vs} />
        <StatCard
          icon={Percent}
          tone="info"
          label="Platform commission"
          value={money(c.commission)}
          delta={d(c.commission, p.commission)}
          sub={c.commission_reversed ? `${money(c.commission_reversed)} reversed by refunds` : "As frozen on each order"}
        />
        <StatCard icon={Store} tone="info" label="Seller earnings" value={money(c.seller_earnings)} delta={d(c.seller_earnings, p.seller_earnings)} sub="After commission, fees and tax withheld" />
        <StatCard
          icon={Ticket}
          tone="warning"
          label="Discounts"
          value={money(c.discount)}
          delta={d(c.discount, p.discount, true)}
          sub={listNote ? `Coupons · ${money(c.b2c.list_discount + c.b2b.list_discount)} off list prices` : "Coupon discounts"}
        />
        <StatCard icon={RotateCcw} tone="danger" label="Refunds" value={money(c.refunds)} delta={d(c.refunds, p.refunds, true)} sub="Refunds for goods, by order date" />
        <StatCard icon={Calculator} label="Average order value" value={money(Math.round(aov * 100) / 100)} delta={d(aov, aovPrev)} sub="Gross sales ÷ orders" />
        <StatCard icon={ShoppingBag} label="B2C sales" value={money(c.b2c.gross)} delta={d(c.b2c.gross, p.b2c.gross)} sub={`${count(c.b2c.orders)} retail orders`} />
        <StatCard icon={Briefcase} tone="b2b" label="B2B sales" value={money(c.b2b.gross)} delta={d(c.b2b.gross, p.b2b.gross)} sub={`${count(c.b2b.orders)} wholesale orders`} />
      </section>
    </div>
  );
}

function grainHrefs(q: SalesQuery): Record<SalesGrain, string> {
  return {
    day: salesHref(q, { grain: "day" }),
    week: salesHref(q, { grain: "week" }),
    month: salesHref(q, { grain: "month" })
  };
}

async function TrendSection({ q }: { q: SalesQuery }) {
  let points: Awaited<ReturnType<typeof getSalesTrend>>;
  try {
    points = await getSalesTrend(q);
  } catch (e) {
    console.error("admin_sales_trend_failed", e);
    return <SectionError title="Sales trend" />;
  }
  const b2c = points.reduce((s, x) => s + x.b2c, 0);
  const b2b = points.reduce((s, x) => s + x.b2b, 0);
  return (
    <div className="grid grid-cols-1 2xl:grid-cols-3 gap-5">
      <div className="2xl:col-span-2 min-w-0">
        <Panel title="Sales trend" subtitle="Net sales are gross less coupon discounts and refunds; commission is net of refund reversals">
          <SalesTrendChart points={points} grain={q.grain} grainHrefs={grainHrefs(q)} />
        </Panel>
      </div>
      <Panel title="B2C vs B2B sales" subtitle="Gross sales by channel">
        <ChannelSplitChart points={points} grain={q.grain} b2c={b2c} b2b={b2b} />
      </Panel>
    </div>
  );
}

async function TopSection({ q }: { q: SalesQuery }) {
  let sellers: Awaited<ReturnType<typeof listSellerSales>>;
  let products: Awaited<ReturnType<typeof listProductPerformance>>;
  try {
    [sellers, products] = await Promise.all([
      listSellerSales({ ...q, sort: "gross", dir: "desc" }, { limit: 5, offset: 0 }),
      listProductPerformance(q, { limit: 5, offset: 0, sort: "units", dir: "desc" })
    ]);
  } catch (e) {
    console.error("admin_sales_top_failed", e);
    return <SectionError title="Top sellers and products" />;
  }
  const more = (tab: string) => (
    <Link href={salesHref(q, { tab, page: undefined })} className="text-[12px] font-bold text-navy-800 hover:underline">
      See all
    </Link>
  );
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <Panel title="Top sellers" subtitle="By gross sales" actions={more("sellers")}>
        {sellers.rows.length === 0 ? (
          <p className="text-sm text-ink-500">No sales found for this period.</p>
        ) : (
          <ol className="divide-y divide-ink-100">
            {sellers.rows.map((s, i) => (
              <li key={s.seller_id} className="py-2 flex items-center gap-3 text-[13px]">
                <span className="w-5 text-ink-400 tabular-nums">{i + 1}</span>
                <span className="flex-1 min-w-0 truncate font-semibold text-ink-900">{s.seller_name ?? "Unnamed seller"}</span>
                <span className="text-ink-500 tabular-nums">{count(s.orders)} order{s.orders === 1 ? "" : "s"}</span>
                <span className="w-28 text-right tabular-nums font-bold">{money(s.gross)}</span>
              </li>
            ))}
          </ol>
        )}
      </Panel>
      <Panel title="Best-selling products" subtitle="By units sold" actions={more("products")}>
        {products.rows.length === 0 ? (
          <p className="text-sm text-ink-500">No sales found for this period.</p>
        ) : (
          <ol className="divide-y divide-ink-100">
            {products.rows.map((p, i) => (
              <li key={p.product_id ?? p.product_name} className="py-2 flex items-center gap-3 text-[13px]">
                <span className="w-5 text-ink-400 tabular-nums">{i + 1}</span>
                <span className="flex-1 min-w-0 truncate font-semibold text-ink-900">{p.product_name}</span>
                <span className="text-ink-500 tabular-nums">{count(p.units)} sold</span>
                <span className="w-28 text-right tabular-nums font-bold">{money(p.gross)}</span>
              </li>
            ))}
          </ol>
        )}
      </Panel>
    </div>
  );
}

// --- Tabs -------------------------------------------------------------------

/**
 * The owner's Sales Execution Sheet format. Every row for the period is read
 * once (capped at 10,000) so the totals cover the period, not only the page.
 */
async function ExecutionSection({ q }: { q: SalesQuery }) {
  try {
    const all = await listSalesExecution(q, { limit: 10000, offset: 0 });
    const start = (q.page - 1) * PAGE_SIZE;
    return (
      <Panel
        title="Sales execution sheet"
        subtitle="One row per seller per order. GST is taken out of GST-inclusive prices: seller and delivery in the same state → CGST + SGST, otherwise IGST."
        flush
      >
        <ExecutionSheetTable rows={all.rows.slice(start, start + PAGE_SIZE)} total={all.total} totals={executionTotals(all.rows)} query={q} />
      </Panel>
    );
  } catch (e) {
    console.error("admin_sales_execution_failed", e);
    return <SectionError title="Sales execution sheet" />;
  }
}

async function TransactionsSection({ q }: { q: SalesQuery }) {
  try {
    const data = await listSalesTransactions(q);
    return (
      <Panel title="Transactions" subtitle={`${count(data.total)} order${data.total === 1 ? "" : "s"} · select one for the full breakdown`} flush>
        <TransactionsTable data={data} query={q} />
      </Panel>
    );
  } catch (e) {
    console.error("admin_sales_transactions_failed", e);
    return <SectionError title="Transactions" />;
  }
}

async function SellersSection({ q }: { q: SalesQuery }) {
  try {
    const data = await listSellerSales(q);
    return (
      <Panel title="Seller sales" subtitle={`${count(data.total)} seller${data.total === 1 ? "" : "s"} with sales · select one for detailed analytics`} flush>
        <SellerSalesTable data={data} query={q} />
      </Panel>
    );
  } catch (e) {
    console.error("admin_sales_sellers_failed", e);
    return <SectionError title="Seller sales" />;
  }
}

async function ProductsSection({ q }: { q: SalesQuery }) {
  try {
    const data = await listProductPerformance(q);
    return (
      <Panel title="Product performance" subtitle={`${count(data.total)} product${data.total === 1 ? "" : "s"} sold`} flush>
        <ProductPerformanceTable data={data} query={q} />
      </Panel>
    );
  } catch (e) {
    console.error("admin_sales_products_failed", e);
    return <SectionError title="Product performance" />;
  }
}

async function CategoriesSection({ q }: { q: SalesQuery }) {
  try {
    const roots = await getCategoryPerformance(q);
    return (
      <Panel title="Categories & brands" subtitle="Each level carries its own totals; orders are counted once per level" flush>
        <CategoryTree roots={roots} />
      </Panel>
    );
  } catch (e) {
    console.error("admin_sales_categories_failed", e);
    return <SectionError title="Category performance" />;
  }
}

async function AgentsSection({ q }: { q: SalesQuery }) {
  try {
    const rows = await listAgentSales(q);
    return (
      <Panel title="Agent sales" subtitle="Sales through the B2B buyers each agent referred · select one for the coin ledger" flush>
        <AgentSalesTable rows={rows} query={q} />
      </Panel>
    );
  } catch (e) {
    console.error("admin_sales_agents_failed", e);
    return <SectionError title="Agent sales" />;
  }
}

/** B2C and B2B side by side, each forced to its own channel so neither filter hides the other. */
async function ChannelsSection({ q }: { q: SalesQuery }) {
  let b2c: SalesOverview;
  let b2b: SalesOverview;
  let points: Awaited<ReturnType<typeof getSalesTrend>>;
  try {
    const [c, b, t] = await Promise.all([
      getSalesOverview(q, { channel: "b2c" }),
      getSalesOverview(q, { channel: "b2b" }),
      getSalesTrend({ ...q, filters: { ...q.filters, channel: undefined } })
    ]);
    b2c = c.current;
    b2b = b.current;
    points = t;
  } catch (e) {
    console.error("admin_sales_channels_failed", e);
    return <SectionError title="B2C and B2B sales" />;
  }
  const r = b2c.b2c;
  const w = b2b.b2b;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Panel title="B2C · retail" subtitle="Customer orders on the storefront and app">
          <ChannelFigureList
            rows={[
              ["Retail GMV", money(r.gross)],
              ["Net sales", money(r.net)],
              ["Orders", count(r.orders)],
              ["Average order value", money(r.orders ? Math.round((r.gross / r.orders) * 100) / 100 : 0)],
              ["COD sales", money(r.cod_gross)],
              ["Prepaid sales (Razorpay)", money(r.razorpay_gross)],
              ["Coupon discounts", money(r.discount)],
              [
                "Discount off MRP",
                r.list_recorded ? `${money(r.list_discount)} (${count(r.list_recorded)} of ${count(r.lines)} lines recorded)` : "Not recorded for these orders"
              ],
              ["Refunds", money(r.refunds)],
              ["Platform commission", money(r.commission)]
            ]}
          />
        </Panel>
        <Panel title="B2B · wholesale" subtitle="Bulk orders from verified business buyers, paid by bank transfer">
          <ChannelFigureList
            rows={[
              ["Wholesale GMV", money(w.gross)],
              ["Net sales", money(w.net)],
              ["Bulk units", count(w.units)],
              ["Bulk orders", count(w.orders)],
              ["Average bulk order value", money(w.orders ? Math.round((w.gross / w.orders) * 100) / 100 : 0)],
              [
                "Tier pricing discounts",
                w.list_recorded ? `${money(w.list_discount)} (${count(w.list_recorded)} of ${count(w.lines)} lines recorded)` : "Not recorded for these orders"
              ],
              ["Bank transfer", money(w.bank_transfer_gross)],
              ["Razorpay", "Not offered for B2B"],
              ["Seller earnings", money(w.seller_earnings)],
              ["Agent-attributed sales", money(w.agent_gross)],
              ["Agent rewards (coins)", count(Math.round(w.agent_reward))]
            ]}
          />
        </Panel>
      </div>
      <Panel title="B2C vs B2B sales" subtitle="Gross sales by channel, ignoring the order type filter">
        <ChannelSplitChart points={points} grain={q.grain} b2c={points.reduce((s, x) => s + x.b2c, 0)} b2b={points.reduce((s, x) => s + x.b2b, 0)} />
      </Panel>
    </div>
  );
}

function ChannelFigureList({ rows }: { rows: Array<[string, string]> }) {
  return (
    <div>
      {rows.map(([k, v]) => (
        <Figure key={k} label={k} value={v} muted={v.startsWith("Not ")} />
      ))}
    </div>
  );
}

