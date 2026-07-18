"use client";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { rupees } from "@/lib/format";
import type { EarningsRow, Payout } from "../types";
import { DataCard, DataCardHeader, DataCardRow } from "@/components/DataCard";

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function EarningsReport({ commissionPct }: { commissionPct: number }) {
  const today = new Date();
  const thirtyAgo = new Date(today.getTime() - 30 * 86400 * 1000);
  const [from, setFrom] = useState(isoDate(thirtyAgo));
  const [to, setTo] = useState(isoDate(today));
  const [data, setData] = useState<{
    rows: EarningsRow[];
    total_gross: number;
    total_commission: number;
    total_net: number;
  } | null>(null);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Debounce: typing into the date input fires onChange per keystroke for
    // some browsers — wait for it to settle before hitting the API.
    const timer = setTimeout(() => {
      void (async () => {
        setLoading(true);
        const fromIso = new Date(from).toISOString();
        const toIso = new Date(`${to}T23:59:59`).toISOString();
        const [earnRes, payRes] = await Promise.all([
          fetch(`/api/seller/earnings?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`).then(r => r.json()),
          fetch(`/api/seller/payouts`).then(r => r.json())
        ]);
        setData(earnRes);
        setPayouts(payRes.items ?? []);
        setLoading(false);
      })();
    }, 300);
    return () => clearTimeout(timer);
  }, [from, to]);

  return (
    <div className="space-y-6">
      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <div className="flex flex-col md:flex-row md:items-end gap-3 md:gap-5">
          <div>
            <label className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">From</label>
            <input
              type="date"
              value={from}
              max={to}
              onChange={e => setFrom(e.target.value)}
              className="block mt-1 h-10 px-3 rounded-md border border-ink-200 font-ui text-sm outline-none focus:border-orange-500"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">To</label>
            <input
              type="date"
              value={to}
              min={from}
              onChange={e => setTo(e.target.value)}
              className="block mt-1 h-10 px-3 rounded-md border border-ink-200 font-ui text-sm outline-none focus:border-orange-500"
            />
          </div>
          <div className="md:ml-auto flex items-center gap-4">
            <span className="text-[13px] text-ink-600">
              Commission rate <b className="text-ink-900">{commissionPct}%</b> · set by admin
            </span>
            <a
              href={`/api/seller/earnings/export?from=${encodeURIComponent(
                new Date(from).toISOString()
              )}&to=${encodeURIComponent(new Date(`${to}T23:59:59`).toISOString())}`}
              download
              className="h-10 px-3 inline-flex items-center gap-1.5 rounded-md border border-ink-200 text-sm font-semibold text-ink-700 hover:bg-ink-100 shrink-0"
            >
              <Download size={16} strokeWidth={1.75} /> Export CSV
            </a>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5">
          <Kpi label="Gross sales" value={data ? rupees(data.total_gross) : "—"} />
          <Kpi label="Platform commission" value={data ? `−${rupees(data.total_commission)}` : "—"} tone="warn" />
          <Kpi label="Net earnings" value={data ? rupees(data.total_net) : "—"} tone="success" />
        </div>
      </section>

      <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
        <header className="px-5 py-3 border-b border-ink-100">
          <h2 className="font-display font-extrabold text-base">Per-order breakdown</h2>
        </header>
        {/* Mobile: stacked cards */}
        <div className="md:hidden p-4 flex flex-col gap-3">
          {loading && <p className="text-center py-2 text-sm text-ink-500">Loading…</p>}
          {!loading && data?.rows.length === 0 && <p className="text-center py-2 text-sm text-ink-500">No sales in this period.</p>}
          {data?.rows.map((r, i) => (
            <DataCard key={`m-${r.order_no}-${i}`}>
              <DataCardHeader trailing={<span className="font-bold text-success-700" style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(r.net)}</span>}>
                <div className="font-semibold">{r.item_name}</div>
                <div className="text-[11px] text-ink-500 font-mono">{r.order_no} · {new Date(r.date).toLocaleDateString("en-IN")}</div>
              </DataCardHeader>
              <DataCardRow label="Qty / Gross">
                <span style={{ fontVariantNumeric: "tabular-nums" }}>× {r.qty} · {rupees(r.gross)}</span>
              </DataCardRow>
              <DataCardRow label="Commission">
                <span className="text-warning-700" style={{ fontVariantNumeric: "tabular-nums" }}>−{rupees(r.commission_amount)} ({r.commission_pct}%)</span>
              </DataCardRow>
            </DataCard>
          ))}
        </div>
        {/* Desktop: table */}
        <div className="hidden md:block overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
            <tr>
              <th className="text-left px-4 py-2.5">Date</th>
              <th className="text-left px-4 py-2.5">Order</th>
              <th className="text-left px-4 py-2.5">Item</th>
              <th className="text-right px-4 py-2.5">Qty</th>
              <th className="text-right px-4 py-2.5">Gross</th>
              <th className="text-right px-4 py-2.5">Commission</th>
              <th className="text-right px-4 py-2.5">Net</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {loading && (
              <tr>
                <td colSpan={7} className="text-center py-6 text-sm text-ink-500">
                  Loading…
                </td>
              </tr>
            )}
            {!loading && data?.rows.length === 0 && (
              <tr>
                <td colSpan={7} className="text-center py-6 text-sm text-ink-500">
                  No sales in this period.
                </td>
              </tr>
            )}
            {data?.rows.map((r, i) => (
              <tr key={`${r.order_no}-${i}`}>
                <td className="px-4 py-2.5 text-[13px] text-ink-600">
                  {new Date(r.date).toLocaleDateString("en-IN")}
                </td>
                <td className="px-4 py-2.5 font-mono text-[12px]">{r.order_no}</td>
                <td className="px-4 py-2.5 font-semibold">{r.item_name}</td>
                <td className="px-4 py-2.5 text-right" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {r.qty}
                </td>
                <td className="px-4 py-2.5 text-right" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {rupees(r.gross)}
                </td>
                <td
                  className="px-4 py-2.5 text-right text-warning-700"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  −{rupees(r.commission_amount)} ({r.commission_pct}%)
                </td>
                <td
                  className="px-4 py-2.5 text-right font-bold text-success-700"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {rupees(r.net)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </section>

      <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
        <header className="px-5 py-3 border-b border-ink-100">
          <h2 className="font-display font-extrabold text-base">Payout history</h2>
        </header>
        {/* Mobile: stacked cards */}
        <div className="md:hidden p-4 flex flex-col gap-3">
          {payouts.length === 0 && <p className="text-center py-2 text-sm text-ink-500">No payouts yet.</p>}
          {payouts.map(p => (
            <DataCard key={`m-${p.id}`}>
              <DataCardHeader trailing={<PayoutStatus status={p.status} />}>
                <div className="text-[13px] font-semibold">
                  {new Date(p.period_start).toLocaleDateString("en-IN")} – {new Date(p.period_end).toLocaleDateString("en-IN")}
                </div>
              </DataCardHeader>
              <DataCardRow label="Gross"><span style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(p.gross)}</span></DataCardRow>
              <DataCardRow label="Net"><span className="font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(p.net)}</span></DataCardRow>
              <DataCardRow label="UTR / paid on">
                {p.utr ? (
                  <span className="text-right">
                    <span className="font-mono">{p.utr}</span>
                    {p.paid_at && <span className="block text-ink-500">{new Date(p.paid_at).toLocaleDateString("en-IN")}</span>}
                  </span>
                ) : "—"}
              </DataCardRow>
            </DataCard>
          ))}
        </div>
        {/* Desktop: table */}
        <div className="hidden md:block overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
            <tr>
              <th className="text-left px-4 py-2.5">Period</th>
              <th className="text-right px-4 py-2.5">Gross</th>
              <th className="text-right px-4 py-2.5">Net</th>
              <th className="text-left px-4 py-2.5">Status</th>
              <th className="text-left px-4 py-2.5">UTR / paid on</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {payouts.length === 0 && (
              <tr>
                <td colSpan={5} className="text-center py-6 text-sm text-ink-500">
                  No payouts yet.
                </td>
              </tr>
            )}
            {payouts.map(p => (
              <tr key={p.id}>
                <td className="px-4 py-2.5 text-[13px] text-ink-600">
                  {new Date(p.period_start).toLocaleDateString("en-IN")} – {new Date(p.period_end).toLocaleDateString("en-IN")}
                </td>
                <td className="px-4 py-2.5 text-right" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {rupees(p.gross)}
                </td>
                <td
                  className="px-4 py-2.5 text-right font-bold"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {rupees(p.net)}
                </td>
                <td className="px-4 py-2.5">
                  <PayoutStatus status={p.status} />
                </td>
                <td className="px-4 py-2.5 text-[12px] text-ink-600">
                  {p.utr ? (
                    <>
                      <span className="font-mono">{p.utr}</span>
                      {p.paid_at && <span className="ml-2 text-ink-500">{new Date(p.paid_at).toLocaleDateString("en-IN")}</span>}
                    </>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </section>
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "success" | "warn" }) {
  const color = tone === "success" ? "text-success-700" : tone === "warn" ? "text-warning-700" : "text-navy-800";
  return (
    <div className="bg-[var(--bg-page)] border border-ink-100 rounded-md p-3">
      <div className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">{label}</div>
      <div
        className={`font-display font-extrabold text-2xl mt-1 ${color}`}
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {value}
      </div>
    </div>
  );
}

const PAYOUT_LABEL: Record<Payout["status"], { bg: string; text: string; label: string }> = {
  pending: { bg: "bg-ink-100", text: "text-ink-700", label: "Pending" },
  payable: { bg: "bg-warning-50", text: "text-warning-700", label: "Payable" },
  processing: { bg: "bg-info-50", text: "text-info-700", label: "Processing" },
  paid: { bg: "bg-success-50", text: "text-success-700", label: "Paid" },
  failed: { bg: "bg-danger-50", text: "text-danger-700", label: "Failed" }
};
function PayoutStatus({ status }: { status: Payout["status"] }) {
  const s = PAYOUT_LABEL[status];
  return <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${s.bg} ${s.text}`}>{s.label}</span>;
}
