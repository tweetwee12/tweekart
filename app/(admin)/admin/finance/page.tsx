import Link from "next/link";
import { Download } from "lucide-react";
import { listAgentWithdrawals, listPendingB2BPayments, listGstRateReference } from "@/features/admin/server";
import { B2BPaymentsReviewer } from "@/features/admin/components/B2BPaymentsReviewer";
import { AgentWithdrawalsAdminTable } from "@/features/admin/components/AgentWithdrawalsAdminTable";
import { GstRateReferenceManager } from "@/features/admin/components/GstRateReferenceManager";
import { AdjustmentForm, FeeRules, FinanceSettingsForm, GeneratePayoutsButton, PayoutQueue } from "@/features/admin/components/FinanceAdmin";
import { getFinanceOverview, getFinanceSettings, listFeeRules, listLedger, listPayoutQueue, listSellersBrief } from "@/features/finance/server";
import { inr } from "@/features/finance/format";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const RANGES = [30, 90, 365] as const;
const when = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const KIND: Record<string, string> = { sale: "Sale settled", payout: "Payout", adjustment: "Adjustment", reversal: "Reversal" };

export default async function AdminFinancePage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const raw = Number((await searchParams).days);
  const days = (RANGES as readonly number[]).includes(raw) ? raw : 30;
  const [o, settings, feeRules, payouts, ledger, sellers, { data: cats }, receipts, withdrawals, gstRates] = await Promise.all([
    getFinanceOverview(days),
    getFinanceSettings(),
    listFeeRules(),
    listPayoutQueue(),
    listLedger(40),
    listSellersBrief(),
    supabaseAdmin().from("categories").select("id, name").order("name"),
    listPendingB2BPayments(),
    listAgentWithdrawals("pending"),
    listGstRateReference()
  ]);
  const balanced = o.trial_balance.debits === o.trial_balance.credits;

  return (
    <div className="space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Finance</h1>
          <p className="text-sm text-ink-600 mt-1">
            Seller settlements from the double-entry ledger: commission, GST on fees, TDS and TCS per order, payouts and adjustments.
          </p>
        </div>
        <nav className="inline-flex rounded-md border border-ink-200 bg-white p-0.5" aria-label="Date range">
          {RANGES.map(r => (
            <Link key={r} href={`/admin/finance?days=${r}`} className={`px-3 py-1.5 rounded text-[13px] font-bold ${r === days ? "bg-navy-800 text-white" : "text-ink-600 hover:bg-ink-100"}`}>
              {r === 365 ? "1 year" : `${r} days`}
            </Link>
          ))}
        </nav>
      </header>

      <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Kpi label="Gross merchandise value" value={inr(o.gmv)} sub={`${o.parcels} seller parcels, not cancelled`} />
        <Kpi label="Commission" value={inr(o.commission)} sub={o.platform_fee > 0 ? `+ ${inr(o.platform_fee)} platform fees` : "no platform fee"} />
        <Kpi label="GST on fees (output)" value={inr(o.gst_on_fees)} sub="payable to government" />
        <Kpi label="Income-tax TDS" value={inr(o.tds)} sub={`+ ${inr(o.tcs)} GST TCS, to remit`} />
        <Kpi label="Seller settlements" value={inr(o.settlement)} sub={`${inr(o.pending)} pending · ${inr(o.on_hold)} in return window`} />
        <Kpi label="Refunds" value={inr(o.refunds)} sub={o.shipping > 0 ? `${inr(o.shipping)} delivery recovered` : "in this period"} />
      </section>
      <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Kpi label="Owed to sellers now" value={inr(o.seller_liability)} sub="ledger balance, all time" strong />
        <Kpi label="Payouts to send" value={inr(o.payouts_open)} sub="approved, not paid" />
        <Kpi label="Paid out" value={inr(o.payouts_paid)} sub="in this period" />
        <Kpi
          label="Trial balance"
          value={balanced ? "Balanced" : "OUT OF BALANCE"}
          sub={`Dr ${inr(o.trial_balance.debits)} = Cr ${inr(o.trial_balance.credits)}`}
          tone={balanced ? undefined : "bad"}
        />
      </section>

      <Card
        title="Seller payouts"
        sub={`Sellers are paid from their ledger balance: parcels reach it ${settings.settlement_hold_days} days after delivery with no open return. Minimum payout ${inr(settings.min_payout)}.`}
        action={<GeneratePayoutsButton />}
      >
        <PayoutQueue rows={payouts} />
        <p className="text-[11px] text-ink-500 mt-3">
          Send the money from your bank, then record its UTR here. Automatic transfers need a RazorpayX account; until then payouts are sent by hand.
        </p>
      </Card>

      <div className="grid xl:grid-cols-2 gap-5">
        <Card title="Rates" sub={`Last changed ${when.format(new Date(settings.updated_at))}. New orders use the rates in force when they are placed.`}>
          <FinanceSettingsForm settings={settings} />
        </Card>
        <div className="space-y-5">
          <Card title="Platform fees" sub="Fixed fees on top of category commission.">
            <FeeRules rules={feeRules} categories={(cats ?? []) as Array<{ id: string; name: string }>} />
          </Card>
          <Card title="Adjust a seller's balance" sub="Damaged-item claims, recoveries after a return on a paid order, goodwill credits.">
            <AdjustmentForm sellers={sellers} />
          </Card>
        </div>
      </div>

      <Card
        title="Ledger"
        sub="Every movement of money, in double entry. Nothing here can be edited — a mistake is corrected with a new, reversing entry."
        action={
          <a
            href="/api/admin/finance/tax-report?days=365"
            className="h-9 px-3 inline-flex items-center gap-1.5 rounded-md border border-ink-300 bg-white text-[13px] font-bold text-ink-800 hover:bg-ink-100"
          >
            <Download size={14} strokeWidth={2} /> TDS & TCS report (CSV)
          </a>
        }
      >
        <div className="grid lg:grid-cols-[320px_1fr] gap-5">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 mb-2">Account balances</div>
            <ul className="text-[13px] divide-y divide-ink-100">
              {o.accounts.map(a => (
                <li key={a.code} className="py-1.5 flex justify-between gap-3">
                  <span>
                    {a.name}
                    <span className="block text-[10px] uppercase tracking-wider text-ink-400">{a.kind}</span>
                  </span>
                  {/* Debit-normal accounts show as they are; credit-normal ones as a positive credit balance. */}
                  <span className="tabular-nums font-semibold">{inr(a.kind === "asset" || a.kind === "expense" ? a.balance : -a.balance)}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="overflow-x-auto">
            {ledger.length === 0 ? (
              <p className="text-sm text-ink-500">No transactions yet. The first sale posts once a delivered parcel clears its return window.</p>
            ) : (
              <table className="w-full min-w-[620px] text-[13px]">
                <thead className="text-ink-500 text-[11px] font-bold uppercase tracking-wider">
                  <tr>
                    <th className="text-left pb-2">When</th>
                    <th className="text-left pb-2 pl-3">Transaction</th>
                    <th className="text-left pb-2 pl-3">Entries</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100 align-top">
                  {ledger.map(t => (
                    <tr key={t.id}>
                      <td className="py-2 whitespace-nowrap text-ink-600">{when.format(new Date(t.created_at))}</td>
                      <td className="py-2 pl-3">
                        <div className="font-semibold">{KIND[t.kind] ?? t.kind}</div>
                        <div className="text-[12px] text-ink-600">{t.memo}</div>
                        {t.seller_name && <div className="text-[11px] text-ink-500">{t.seller_name}</div>}
                      </td>
                      <td className="py-2 pl-3">
                        {t.entries.map((e, i) => (
                          <div key={i} className="flex justify-between gap-4 font-mono text-[11px]">
                            <span className={e.credit ? "pl-4" : ""}>{e.account}</span>
                            <span className="tabular-nums">{e.debit ? `Dr ${e.debit.toFixed(2)}` : `Cr ${e.credit.toFixed(2)}`}</span>
                          </div>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </Card>

      <section className="space-y-3">
        <h2 className="font-display font-extrabold text-lg">B2B payment receipts</h2>
        <B2BPaymentsReviewer receipts={receipts as Parameters<typeof B2BPaymentsReviewer>[0]["receipts"]} />
      </section>

      <section className="space-y-3">
        <h2 className="font-display font-extrabold text-lg">Agent withdrawals (pending)</h2>
        <AgentWithdrawalsAdminTable rows={withdrawals as Parameters<typeof AgentWithdrawalsAdminTable>[0]["rows"]} />
      </section>

      <section className="space-y-3">
        <h2 className="font-display font-extrabold text-lg">GST rate reference (HSN picker)</h2>
        <GstRateReferenceManager rows={gstRates} />
      </section>
    </div>
  );
}

function Kpi({ label, value, sub, strong, tone }: { label: string; value: string; sub: string; strong?: boolean; tone?: "bad" }) {
  return (
    <div className={`rounded-xl border p-4 min-w-0 ${strong ? "bg-navy-800 border-navy-800 text-white" : tone === "bad" ? "bg-danger-50 border-danger-500" : "bg-white border-ink-200"}`}>
      <div className={`text-[11px] font-bold uppercase tracking-wider ${strong ? "text-white/70" : "text-ink-500"}`}>{label}</div>
      <div className="font-display font-extrabold text-lg sm:text-xl mt-1 tabular-nums truncate">{value}</div>
      <div className={`text-[11px] mt-0.5 ${strong ? "text-white/70" : "text-ink-500"}`}>{sub}</div>
    </div>
  );
}

function Card({ title, sub, action, children }: { title: string; sub?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-ink-200 rounded-xl p-4 sm:p-5 min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h2 className="font-display font-extrabold text-lg">{title}</h2>
          {sub && <p className="text-[12px] text-ink-500 mt-0.5 max-w-3xl">{sub}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
