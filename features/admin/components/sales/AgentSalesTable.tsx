"use client";

import { useCallback, useState } from "react";
import type { AgentSalesDetail, AgentSalesRow } from "@/features/admin/server/sales";
import { salesHref, type SalesQuery } from "@/features/admin/sales-query";
import { Drawer, DrawerState, useDrawerData } from "./Drawer";
import { count, fmtDate, fmtDateTime, money } from "./format";
import { EmptyState, StatusBadge, TD, TDN, THEAD, Th } from "./ui";

export function AgentSalesTable({ rows, query }: { rows: AgentSalesRow[]; query: SalesQuery }) {
  const [open, setOpen] = useState<AgentSalesRow | null>(null);
  const close = useCallback(() => setOpen(null), []);
  if (rows.length === 0) return <EmptyState title="No agents yet" hint="Agents appear here once one is set up." />;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-[13px]">
          <thead className={THEAD}>
            <tr>
              <Th align="left">Agent</Th>
              <Th align="left">Referral code</Th>
              <Th>Referred customers</Th>
              <Th>Orders</Th>
              <Th>Gross sales</Th>
              <Th>Net sales</Th>
              <Th>Coins earned</Th>
              <Th>Coins reversed</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {rows.map(a => (
              <tr key={a.agent_id} className="hover:bg-[var(--bg-page)] cursor-pointer" onClick={() => setOpen(a)}>
                <td className={TD}>
                  <button type="button" className="font-bold text-navy-800 hover:underline text-left">
                    {a.agent_name}
                  </button>
                </td>
                <td className={`${TD} font-mono text-[12px]`}>{a.referral_code}</td>
                <td className={TDN}>
                  {count(a.referred)}
                  {a.referred_in_period > 0 && <span className="text-success-700 text-[11px] font-bold"> +{a.referred_in_period}</span>}
                </td>
                <td className={TDN}>{count(a.orders)}</td>
                <td className={TDN}>{money(a.gross)}</td>
                <td className={`${TDN} font-semibold`}>{money(a.net)}</td>
                <td className={TDN}>{count(a.coins_earned)}</td>
                <td className={`${TDN} ${a.coins_reversed ? "text-danger-700" : "text-ink-400"}`}>{a.coins_reversed ? count(a.coins_reversed) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-4 py-3 text-[11px] text-ink-500">
        Agents refer B2B buyers; their sales are those buyers&apos; verified B2B orders in the period. Coins are counted by the
        date of the ledger entry (+N marks customers referred in this period). Reversals come from cancelled orders and rejected
        receipts.
      </p>
      <AgentDrawer agent={open} query={query} onClose={close} />
    </>
  );
}

function AgentDrawer({ agent, query, onClose }: { agent: AgentSalesRow | null; query: SalesQuery; onClose: () => void }) {
  const url = agent ? salesHref({ ...query, page: 1 }, { tab: undefined, sort: undefined, dir: undefined, page: undefined }, `/api/admin/sales/agents/${agent.agent_id}`) : null;
  const { data: d, loading, error, retry } = useDrawerData<AgentSalesDetail>(url);
  return (
    <Drawer open={!!agent} onClose={onClose} title={agent?.agent_name ?? "Agent"} subtitle={agent ? `Referral code ${agent.referral_code}` : undefined} wide>
      <DrawerState loading={loading} error={error} what="agent" retry={retry} />
      {d && <AgentBody d={d} />}
    </Drawer>
  );
}

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-ink-200 rounded-xl p-4 min-w-0">
      <h3 className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-ink-500 mb-2">{title}</h3>
      {children}
    </section>
  );
}

const ENTRY: Record<string, string> = { earn: "Earned", withdraw: "Withdrawal", adjustment: "Adjustment", reversal: "Reversal" };

function AgentBody({ d }: { d: AgentSalesDetail }) {
  const a = d.agent;
  const reversals = d.ledger.filter(l => l.entry_type === "reversal" || (l.entry_type === "earn" && l.status === "rejected"));
  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ["Referred customers", count(a.referred)],
          ["Generated sales", money(a.gross)],
          ["Attributed orders", count(a.orders)],
          ["Coins earned (period)", count(a.coins_earned)]
        ].map(([k, v]) => (
          <div key={k} className="bg-white border border-ink-200 rounded-xl p-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 truncate">{k}</div>
            <div className="font-display font-extrabold text-lg text-navy-800 tabular-nums">{v}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Box title="Referred customers">
          {d.referred.length === 0 ? (
            <p className="text-[13px] text-ink-500">No customers referred yet.</p>
          ) : (
            <ul className="divide-y divide-ink-100 max-h-72 overflow-y-auto">
              {d.referred.map(r => (
                <li key={r.buyer_id} className="py-1.5 flex justify-between gap-2 text-[13px]">
                  <span className="truncate text-ink-900">{r.email ?? "Account removed"}</span>
                  <span className="text-ink-500 whitespace-nowrap">{fmtDate(r.registered_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Box>
        <Box title="Attributed orders (period)">
          {d.orders.length === 0 ? (
            <p className="text-[13px] text-ink-500">No sales found for this period.</p>
          ) : (
            <ul className="divide-y divide-ink-100 max-h-72 overflow-y-auto">
              {d.orders.map(o => (
                <li key={o.order_id} className="py-1.5 flex items-center gap-2 text-[13px]">
                  <span className="font-bold text-navy-800">{o.order_no}</span>
                  <span className="text-ink-500 flex-1 truncate">{o.customer_name ?? o.customer_email}</span>
                  <StatusBadge value={o.order_status} />
                  <span className="tabular-nums font-semibold w-24 text-right">{money(o.gross)}</span>
                </li>
              ))}
            </ul>
          )}
        </Box>
      </div>

      <Box title="Coin ledger">
        {d.ledger.length === 0 ? (
          <p className="text-[13px] text-ink-500">No coin entries yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-[13px]">
              <thead className="text-[11px] uppercase tracking-wider text-ink-500">
                <tr>
                  <th className="text-left py-1">When</th>
                  <th className="text-left py-1">Entry</th>
                  <th className="text-left py-1">Order</th>
                  <th className="text-left py-1">Status</th>
                  <th className="text-right py-1">Coins</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {d.ledger.map(l => (
                  <tr key={l.id}>
                    <td className="py-1.5 whitespace-nowrap text-ink-600">{fmtDateTime(l.created_at)}</td>
                    <td className="py-1.5">
                      {ENTRY[l.entry_type] ?? l.entry_type}
                      {l.note && <div className="text-[11px] text-ink-500">{l.note}</div>}
                    </td>
                    <td className="py-1.5 font-mono text-[12px]">{l.order_no ?? "—"}</td>
                    <td className="py-1.5 capitalize text-ink-600">{l.status}</td>
                    <td className={`py-1.5 text-right tabular-nums font-semibold ${l.amount < 0 ? "text-danger-700" : ""}`}>
                      {l.amount > 0 ? "+" : ""}
                      {l.amount.toLocaleString("en-IN")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Box>

      <Box title="Reversals">
        {reversals.length === 0 ? (
          <p className="text-[13px] text-ink-500">No coins have been reversed for this agent.</p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {reversals.map(l => (
              <li key={l.id} className="py-1.5 flex items-center gap-2 text-[13px]">
                <span className="font-mono text-[12px]">{l.order_no ?? "—"}</span>
                <span className="flex-1 text-ink-600 truncate">{l.note ?? (l.entry_type === "earn" ? "Credit withdrawn before it was confirmed" : "Reversed")}</span>
                <span className="tabular-nums font-semibold text-danger-700">{Math.abs(l.amount).toLocaleString("en-IN")}</span>
              </li>
            ))}
          </ul>
        )}
      </Box>
    </>
  );
}
