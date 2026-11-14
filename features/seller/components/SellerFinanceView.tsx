"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronDown, ChevronRight, Wallet } from "lucide-react";
import { inr } from "@/features/finance/format";

type WalletT = { balance: number; reserved: number; available: number; pending: number; on_hold: number; paid: number; adjustments: number };
type Parcel = {
  order_id: string;
  order_no: string;
  placed_at: string;
  state: "pending" | "on_hold" | "settled" | "cancelled";
  release_at: string | null;
  posted_at: string | null;
  commission_basis: string;
  gross: number;
  taxable: number;
  product_gst: number;
  commission: number;
  platform_fee: number;
  gst_on_fees: number;
  shipping: number;
  tcs: number;
  tds: number;
  tds_pct: number;
  /** 115: no TDS under the small-seller exemption; the TDS base caught up when crossing it. */
  tds_exempt?: boolean;
  tds_catch_up_base?: number;
  settlement: number;
  lines: Array<{ name: string; qty: number; gross: number; commission_pct: number; commission: number }>;
};
type Entry = { id: string; kind: string; memo: string; created_at: string; amount: number; order_no: string | null; utr: string | null };
type Payout = { id: string; net: number; status: string; utr: string | null; paid_at: string | null; created_at: string };
type Data = { wallet: WalletT; parcels: Parcel[]; statement: Entry[]; payouts: Payout[]; flags: { has_pan: boolean; has_bank: boolean; has_gstin: boolean } };

const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

const STATE: Record<Parcel["state"], { label: string; cls: string }> = {
  pending: { label: "Pending", cls: "bg-ink-100 text-ink-700" },
  on_hold: { label: "Return window", cls: "bg-warning-50 text-warning-700" },
  settled: { label: "In balance", cls: "bg-success-50 text-success-700" },
  cancelled: { label: "Cancelled", cls: "bg-ink-100 text-ink-500" }
};

const PAYOUT: Record<string, string> = { pending: "Pending", payable: "Approved", processing: "Processing", paid: "Paid", failed: "Failed" };

// Seller → Payments: the wallet from the ledger (migration 083). Every
// number is the server's; nothing here adds up money.
export function SellerFinanceView() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<"orders" | "statement" | "payouts">("orders");

  useEffect(() => {
    fetch("/api/seller/finance")
      .then(r => r.json())
      .then(d => (d.ok ? setData(d as Data) : setError(true)))
      .catch(() => setError(true));
  }, []);

  if (error) return <p className="text-sm text-danger-700">Could not load your payments. Refresh to try again.</p>;
  if (!data) return <p className="text-sm text-ink-500 py-10 text-center">Loading…</p>;
  const w = data.wallet;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Payments</h1>
        <p className="text-sm text-ink-600 mt-1">What each order earns you, what is in your balance, and what has been paid to your bank.</p>
      </div>

      {(!data.flags.has_pan || !data.flags.has_bank) && (
        <div className="space-y-2">
          {!data.flags.has_bank && (
            <Banner>
              No bank account on file, so payouts cannot be sent. <Link href="/seller/account" className="font-bold underline">Add your bank account</Link>.
            </Banner>
          )}
          {!data.flags.has_pan && (
            <Banner>
              No PAN on file: income-tax TDS is 5% of every sale instead of 0.1%. <Link href="/seller/account" className="font-bold underline">Add your PAN</Link>.
            </Banner>
          )}
        </div>
      )}

      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Kpi label="Available" value={inr(w.available)} sub={w.reserved > 0 ? `${inr(w.reserved)} in a payout on its way` : "ready for the next payout"} strong />
        <Kpi label="Pending" value={inr(w.pending)} sub="orders not delivered yet" />
        <Kpi label="In return window" value={inr(w.on_hold)} sub="delivered; released after the window" />
        <Kpi label="Paid to bank" value={inr(w.paid)} sub="all time" />
        <Kpi label="Adjustments" value={inr(w.adjustments)} sub="claims and credits" />
      </section>

      <section className="bg-white border border-ink-200 rounded-xl p-4">
        <div className="flex items-center gap-2 text-[13px] font-bold text-ink-800 mb-2">
          <Wallet size={15} strokeWidth={1.75} className="text-orange-600" /> How you get paid
        </div>
        <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-600">
          {["Order placed", "Delivered", "Return window passes", "Added to your balance", "Paid to your bank"].map((s, i, a) => (
            <Fragment key={s}>
              <li className="font-semibold text-ink-800">{i + 1}. {s}</li>
              {i < a.length - 1 && <ChevronRight size={12} className="text-ink-400" />}
            </Fragment>
          ))}
        </ol>
        <p className="text-[12px] text-ink-500 mt-2">
          From each sale we deduct the platform charge for its category, GST TCS and income-tax TDS. The buyer pays delivery. TCS and TDS are deposited against your GSTIN and PAN, and you claim them back.
        </p>
      </section>

      <div className="flex gap-2">
        {(["orders", "statement", "payouts"] as const).map(t => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`h-9 px-3 rounded-md text-sm font-bold border ${tab === t ? "bg-navy-800 text-white border-navy-800" : "bg-white text-ink-700 border-ink-200 hover:bg-ink-100"}`}
          >
            {t === "orders" ? "Orders" : t === "statement" ? "Statement" : "Payouts"}
          </button>
        ))}
      </div>

      {tab === "orders" && (
        <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
          {data.parcels.length === 0 ? (
            <p className="text-sm text-ink-500 p-6 text-center">No orders yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-ink-50 text-ink-500 text-[11px] font-bold uppercase tracking-wider">
                  <tr>
                    <th className="text-left px-4 py-2">Order</th>
                    <th className="text-left px-3 py-2">Status</th>
                    <th className="text-right px-3 py-2">Sale</th>
                    <th className="text-right px-3 py-2">Deductions</th>
                    <th className="text-right px-4 py-2">You get</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {data.parcels.map(p => {
                    const s = STATE[p.state];
                    const isOpen = open === p.order_id;
                    return (
                      <Fragment key={p.order_id}>
                        <tr className="cursor-pointer hover:bg-ink-50" onClick={() => setOpen(isOpen ? null : p.order_id)}>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-1.5 font-semibold">
                              <ChevronDown size={14} className={`text-ink-400 transition-transform ${isOpen ? "" : "-rotate-90"}`} />
                              {p.order_no}
                            </div>
                            <div className="text-[11px] text-ink-500 pl-5">{day.format(new Date(p.placed_at))}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${s.cls}`}>{s.label}</span>
                            {p.release_at && <div className="text-[11px] text-ink-500 mt-0.5">until {day.format(new Date(p.release_at))}</div>}
                          </td>
                          <td className={`px-3 py-2.5 text-right tabular-nums ${p.state === "cancelled" ? "text-ink-400 line-through" : ""}`}>{inr(p.gross)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-danger-700">{inr(-(p.gross - p.settlement))}</td>
                          <td className={`px-4 py-2.5 text-right tabular-nums font-bold ${p.state === "cancelled" ? "text-ink-400 line-through" : "text-success-700"}`}>
                            {inr(p.settlement)}
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-ink-50/60">
                            <td colSpan={5} className="px-4 py-3">
                              <Breakdown p={p} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === "statement" && (
        <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
          {data.statement.length === 0 ? (
            <p className="text-sm text-ink-500 p-6 text-center">Nothing in your balance yet. Orders arrive here once their return window has passed.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-ink-50 text-ink-500 text-[11px] font-bold uppercase tracking-wider">
                  <tr>
                    <th className="text-left px-4 py-2">Date</th>
                    <th className="text-left px-3 py-2">Details</th>
                    <th className="text-right px-4 py-2">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {data.statement.map(e => (
                    <tr key={e.id}>
                      <td className="px-4 py-2.5 whitespace-nowrap text-ink-600">{day.format(new Date(e.created_at))}</td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold">{e.kind === "sale" ? "Order settled" : e.kind === "payout" ? "Paid to your bank" : e.kind === "adjustment" ? "Adjustment" : "Reversal"}</div>
                        <div className="text-[12px] text-ink-600">{e.memo}</div>
                      </td>
                      <td className={`px-4 py-2.5 text-right tabular-nums font-bold ${e.amount >= 0 ? "text-success-700" : "text-danger-700"}`}>
                        {e.amount >= 0 ? "+" : ""}
                        {inr(e.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === "payouts" && (
        <section className="bg-white border border-ink-200 rounded-xl overflow-hidden">
          {data.payouts.length === 0 ? (
            <p className="text-sm text-ink-500 p-6 text-center">No payouts yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-ink-50 text-ink-500 text-[11px] font-bold uppercase tracking-wider">
                <tr>
                  <th className="text-left px-4 py-2">Date</th>
                  <th className="text-left px-3 py-2">Status</th>
                  <th className="text-left px-3 py-2">Bank reference (UTR)</th>
                  <th className="text-right px-4 py-2">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {data.payouts.map(p => (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5 whitespace-nowrap">{day.format(new Date(p.paid_at ?? p.created_at))}</td>
                    <td className="px-3 py-2.5">{PAYOUT[p.status] ?? p.status}</td>
                    <td className="px-3 py-2.5 font-mono text-[12px]">{p.utr ?? "—"}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-bold">{inr(Number(p.net))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </div>
  );
}

function Breakdown({ p }: { p: Parcel }) {
  const rows: Array<[string, number]> = [
    [`Platform charge${p.commission_basis === "inclusive" ? " (on price incl. GST — ordered before 26 Sep 2026)" : " (on value excl. GST)"}`, -p.commission],
    ...(p.platform_fee > 0 ? ([["Platform fee", -p.platform_fee]] as Array<[string, number]>) : []),
    ...(p.gst_on_fees > 0 ? ([["GST on platform charge", -p.gst_on_fees]] as Array<[string, number]>) : []),
    ...(p.shipping > 0 ? ([["Delivery and return courier you pay", -p.shipping]] as Array<[string, number]>) : []),
    ["GST TCS", -p.tcs],
    [
      p.tds_exempt
        ? "Income-tax TDS — none: your sales this year are within ₹5 lakh"
        : (p.tds_catch_up_base ?? 0) > 0
          ? `Income-tax TDS (${p.tds_pct}%, with ${inr((p.tds_catch_up_base ?? 0) * p.tds_pct / 100)} not taken earlier this year — sales passed ₹5 lakh)`
          : `Income-tax TDS (${p.tds_pct}%)`,
      -p.tds
    ]
  ];
  return (
    <div className="grid md:grid-cols-2 gap-4 text-[13px]">
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 mb-1">Items</div>
        {p.lines.map((l, i) => (
          <div key={i} className="flex justify-between gap-3">
            <span className="line-clamp-1">
              {l.qty} × {l.name} <span className="text-ink-500">· {l.commission_pct}%</span>
            </span>
            <span className="tabular-nums">{inr(l.gross)}</span>
          </div>
        ))}
        <div className="text-[12px] text-ink-500 mt-2">
          Value excl. GST {inr(p.taxable)} · GST in the price {inr(p.product_gst)}
        </div>
      </div>
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 mb-1">Deductions</div>
        <div className="flex justify-between gap-3">
          <span>Sale (incl. GST)</span>
          <span className="tabular-nums">{inr(p.gross)}</span>
        </div>
        {rows.map(([label, v]) => (
          <div key={label} className="flex justify-between gap-3 text-ink-700">
            <span>{label}</span>
            <span className="tabular-nums">{inr(v)}</span>
          </div>
        ))}
        <div className="flex justify-between gap-3 font-bold border-t border-ink-200 mt-1 pt-1">
          <span>You get</span>
          <span className="tabular-nums text-success-700">{inr(p.settlement)}</span>
        </div>
      </div>
    </div>
  );
}

function Kpi({ label, value, sub, strong }: { label: string; value: string; sub: string; strong?: boolean }) {
  return (
    <div className={`rounded-xl border p-4 min-w-0 ${strong ? "bg-navy-800 border-navy-800 text-white" : "bg-white border-ink-200"}`}>
      <div className={`text-[11px] font-bold uppercase tracking-wider ${strong ? "text-white/70" : "text-ink-500"}`}>{label}</div>
      <div className="font-display font-extrabold text-xl sm:text-2xl mt-1 tabular-nums truncate">{value}</div>
      <div className={`text-[11px] mt-0.5 ${strong ? "text-white/70" : "text-ink-500"}`}>{sub}</div>
    </div>
  );
}

function Banner({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-md bg-warning-50 text-warning-700 px-3 py-2 text-[13px]">
      <AlertTriangle size={15} strokeWidth={2} className="mt-0.5 shrink-0" />
      <span>
        {children}
      </span>
    </div>
  );
}
