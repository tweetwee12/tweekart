"use client";
import { useEffect, useState } from "react";
import { IndianRupee, ShoppingCart, Boxes, Receipt, TrendingUp, TrendingDown, Minus, type LucideIcon } from "lucide-react";
import { rupees } from "@/lib/format";
import type { SellerGrowthReport } from "../types";
import { DataCard, DataCardHeader, DataCardRow } from "@/components/DataCard";
import { OrderStatusBadge } from "./StatusBadge";
import { GrowthChart } from "./GrowthChart";

const tnum = { fontVariantNumeric: "tabular-nums" as const };

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

const RANGE_PRESETS = [
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" }
] as const;

export function GrowthReportView() {
  const [rangeDays, setRangeDays] = useState<number>(30);
  const [data, setData] = useState<SellerGrowthReport | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      const to = new Date();
      const from = new Date(to.getTime() - rangeDays * 86400 * 1000);
      const fromIso = new Date(isoDate(from)).toISOString();
      const toIso = new Date(`${isoDate(to)}T23:59:59`).toISOString();
      try {
        const res = await fetch(`/api/seller/reports?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`)
          .then(r => r.json())
          .catch(() => null);
        if (!cancelled) setData(res && res.kpis ? res : null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [rangeDays]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Reports</h1>
          <p className="text-sm text-ink-600 mt-1">Business growth vs the previous equal-length period.</p>
        </div>
        <div className="inline-flex rounded-md border border-ink-200 bg-white p-1 gap-1">
          {RANGE_PRESETS.map(p => (
            <button
              key={p.days}
              type="button"
              onClick={() => setRangeDays(p.days)}
              className={`h-8 px-3 rounded text-[13px] font-bold ${
                rangeDays === p.days ? "bg-navy-800 text-white" : "text-ink-600 hover:bg-ink-100"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <GrowthKpiCard icon={IndianRupee} label="Net revenue" value={data ? rupees(data.kpis.revenue.current) : "—"} pct={data?.kpis.revenue.change_pct ?? null} loading={loading} />
        <GrowthKpiCard icon={Receipt} label="Orders" value={data ? data.kpis.orders.current.toLocaleString("en-IN") : "—"} pct={data?.kpis.orders.change_pct ?? null} loading={loading} />
        <GrowthKpiCard icon={Boxes} label="Units sold" value={data ? data.kpis.units.current.toLocaleString("en-IN") : "—"} pct={data?.kpis.units.change_pct ?? null} loading={loading} />
        <GrowthKpiCard icon={ShoppingCart} label="Avg. order value" value={data ? rupees(data.kpis.aov.current) : "—"} pct={data?.kpis.aov.change_pct ?? null} loading={loading} />
      </section>

      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base mb-4">Revenue trend</h2>
        {loading ? <p className="text-sm text-ink-500 py-8 text-center">Loading…</p> : <GrowthChart series={data?.series ?? []} />}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
          <header className="px-5 py-3 border-b border-ink-100">
            <h2 className="font-display font-extrabold text-base">Top products</h2>
          </header>
          <TopProductsTable data={data} loading={loading} />
        </section>

        <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
          <header className="px-5 py-3 border-b border-ink-100">
            <h2 className="font-display font-extrabold text-base">Orders by status</h2>
          </header>
          <StatusBreakdownTable data={data} loading={loading} />
        </section>
      </div>
    </div>
  );
}

function GrowthBadge({ pct }: { pct: number | null }) {
  if (pct === null) {
    return <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-pill bg-ink-100 text-ink-500">New</span>;
  }
  if (pct === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-[12px] font-bold text-ink-500">
        <Minus size={12} strokeWidth={2.5} /> 0%
      </span>
    );
  }
  const up = pct > 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className={`inline-flex items-center gap-1 text-[12px] font-bold ${up ? "text-success-700" : "text-danger-700"}`}>
      <Icon size={12} strokeWidth={2.5} /> {up ? "+" : ""}{pct}%
    </span>
  );
}

function GrowthKpiCard({
  icon: Icon,
  label,
  value,
  pct,
  loading
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  pct: number | null;
  loading: boolean;
}) {
  return (
    <div className="bg-white border border-ink-200 rounded-xl p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-ink-600 text-[12px] font-bold uppercase tracking-wider">
          <Icon size={14} strokeWidth={1.75} />
          {label}
        </div>
        {!loading && <GrowthBadge pct={pct} />}
      </div>
      <div className="font-display font-extrabold text-3xl tracking-tight mt-2 text-navy-800" style={tnum}>
        {loading ? "—" : value}
      </div>
      <div className="text-[11px] text-ink-500 mt-1">vs previous period</div>
    </div>
  );
}

function TopProductsTable({ data, loading }: { data: SellerGrowthReport | null; loading: boolean }) {
  const rows = data?.top_products ?? [];
  return (
    <>
      <div className="md:hidden p-4 flex flex-col gap-3">
        {loading && <p className="text-center py-2 text-sm text-ink-500">Loading…</p>}
        {!loading && rows.length === 0 && <p className="text-center py-2 text-sm text-ink-500">No sales in this period.</p>}
        {rows.map((r, i) => (
          <DataCard key={`m-${i}`}>
            <DataCardHeader trailing={<span className="font-bold text-navy-800" style={tnum}>{rupees(r.revenue)}</span>}>
              <div className="font-semibold truncate">{r.name}</div>
            </DataCardHeader>
            <DataCardRow label="Units sold"><span style={tnum}>{r.qty}</span></DataCardRow>
          </DataCard>
        ))}
      </div>
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full min-w-[420px] text-sm">
          <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
            <tr>
              <th className="text-left px-4 py-2.5">Product</th>
              <th className="text-right px-4 py-2.5">Units</th>
              <th className="text-right px-4 py-2.5">Revenue</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {loading && <tr><td colSpan={3} className="text-center py-6 text-sm text-ink-500">Loading…</td></tr>}
            {!loading && rows.length === 0 && (
              <tr><td colSpan={3} className="text-center py-6 text-sm text-ink-500">No sales in this period.</td></tr>
            )}
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="px-4 py-2.5 font-semibold">{r.name}</td>
                <td className="px-4 py-2.5 text-right" style={tnum}>{r.qty}</td>
                <td className="px-4 py-2.5 text-right font-bold text-navy-800" style={tnum}>{rupees(r.revenue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function StatusBreakdownTable({ data, loading }: { data: SellerGrowthReport | null; loading: boolean }) {
  const rows = data?.status_breakdown ?? [];
  const total = rows.reduce((s, r) => s + r.count, 0);
  return (
    <>
      <div className="md:hidden p-4 flex flex-col gap-3">
        {loading && <p className="text-center py-2 text-sm text-ink-500">Loading…</p>}
        {!loading && rows.length === 0 && <p className="text-center py-2 text-sm text-ink-500">No orders in this period.</p>}
        {rows.map(r => (
          <DataCard key={r.status}>
            <DataCardHeader trailing={<OrderStatusBadge status={r.status} />}>
              <span className="font-bold" style={tnum}>{r.count} order{r.count === 1 ? "" : "s"}</span>
            </DataCardHeader>
          </DataCard>
        ))}
      </div>
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full min-w-[380px] text-sm">
          <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
            <tr>
              <th className="text-left px-4 py-2.5">Status</th>
              <th className="text-right px-4 py-2.5">Orders</th>
              <th className="text-right px-4 py-2.5">Share</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {loading && <tr><td colSpan={3} className="text-center py-6 text-sm text-ink-500">Loading…</td></tr>}
            {!loading && rows.length === 0 && (
              <tr><td colSpan={3} className="text-center py-6 text-sm text-ink-500">No orders in this period.</td></tr>
            )}
            {rows.map(r => (
              <tr key={r.status}>
                <td className="px-4 py-2.5"><OrderStatusBadge status={r.status} /></td>
                <td className="px-4 py-2.5 text-right font-bold" style={tnum}>{r.count}</td>
                <td className="px-4 py-2.5 text-right text-ink-600" style={tnum}>
                  {total > 0 ? Math.round((r.count / total) * 100) : 0}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
