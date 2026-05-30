"use client";
import { useEffect, useState } from "react";
import type { LedgerEntry } from "../types";
import { DataCard, DataCardList, DataCardHeader, DataCardRow } from "@/components/DataCard";

const TYPE_LABEL: Record<LedgerEntry["entry_type"], string> = {
  earn: "Earn",
  withdraw: "Withdraw",
  adjustment: "Adjustment",
  reversal: "Reversal"
};

const STATUS_TONE: Record<LedgerEntry["status"], { bg: string; text: string; label: string }> = {
  pending: { bg: "bg-warning-50", text: "text-warning-700", label: "Pending" },
  confirmed: { bg: "bg-success-50", text: "text-success-700", label: "Confirmed" },
  rejected: { bg: "bg-danger-50", text: "text-danger-700", label: "Rejected" }
};

export function LedgerTable() {
  const [entries, setEntries] = useState<LedgerEntry[] | null>(null);

  useEffect(() => {
    void (async () => {
      const r = await fetch("/api/agent/ledger");
      const data = await r.json();
      setEntries(data.items ?? []);
    })();
  }, []);

  if (entries === null) {
    return <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">Loading ledger…</div>;
  }
  if (entries.length === 0) {
    return <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">No ledger entries yet. Earn coins by referring B2B buyers.</div>;
  }

  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {entries.map(e => {
          const status = STATUS_TONE[e.status];
          const credit = e.amount >= 0;
          return (
            <DataCard key={`m-${e.id}`}>
              <DataCardHeader trailing={
                <span className={`font-bold ${credit ? "text-success-700" : "text-ink-700"}`} style={{ fontVariantNumeric: "tabular-nums" }}>
                  {credit ? "+" : ""}{e.amount.toLocaleString("en-IN")}
                </span>
              }>
                <div className="font-semibold">{TYPE_LABEL[e.entry_type]}</div>
                <div className="text-[11px] text-ink-500">{new Date(e.created_at).toLocaleDateString("en-IN")}</div>
              </DataCardHeader>
              <DataCardRow label="Source">{e.source}</DataCardRow>
              <DataCardRow label="Order"><span className="font-mono text-[12px]">{e.related_order_id ?? "—"}</span></DataCardRow>
              <DataCardRow label="Status">
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${status.bg} ${status.text}`}>{status.label}</span>
              </DataCardRow>
            </DataCard>
          );
        })}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
          <tr>
            <th className="text-left px-4 py-2.5">Date</th>
            <th className="text-left px-4 py-2.5">Type</th>
            <th className="text-left px-4 py-2.5">Source</th>
            <th className="text-left px-4 py-2.5">Order</th>
            <th className="text-left px-4 py-2.5">Status</th>
            <th className="text-right px-4 py-2.5">Coins</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {entries.map(e => {
            const status = STATUS_TONE[e.status];
            const credit = e.amount >= 0;
            return (
              <tr key={e.id}>
                <td className="px-4 py-2.5 text-[13px] text-ink-600">{new Date(e.created_at).toLocaleDateString("en-IN")}</td>
                <td className="px-4 py-2.5 font-semibold">{TYPE_LABEL[e.entry_type]}</td>
                <td className="px-4 py-2.5 text-ink-700">{e.source}</td>
                <td className="px-4 py-2.5 font-mono text-[12px] text-ink-600">{e.related_order_id ?? "—"}</td>
                <td className="px-4 py-2.5">
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${status.bg} ${status.text}`}>
                    {status.label}
                  </span>
                </td>
                <td
                  className={`px-4 py-2.5 text-right font-bold ${credit ? "text-success-700" : "text-ink-700"}`}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {credit ? "+" : ""}
                  {e.amount.toLocaleString("en-IN")}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </>
  );
}
