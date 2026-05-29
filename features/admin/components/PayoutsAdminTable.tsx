"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { rupees } from "@/lib/format";

type Row = {
  id: string;
  seller_id: string;
  period_start: string;
  period_end: string;
  gross: number;
  net: number;
  status: "pending" | "payable" | "processing" | "paid" | "failed";
};

export function PayoutsAdminTable({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [utrEdit, setUtrEdit] = useState<{ id: string; value: string } | null>(null);

  async function process(id: string) {
    setPendingId(id);
    await fetch(`/api/admin/payouts/${id}/decide`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "process" })
    });
    setPendingId(null);
    router.refresh();
  }

  async function markPaid(id: string, utr: string) {
    setPendingId(id);
    await fetch(`/api/admin/payouts/${id}/decide`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mark_paid", utr })
    });
    setPendingId(null);
    setUtrEdit(null);
    router.refresh();
  }

  return (
    <div className="bg-white border border-ink-200 rounded-xl overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
          <tr>
            <th className="text-left px-4 py-2.5">Seller</th>
            <th className="text-left px-4 py-2.5">Period</th>
            <th className="text-right px-4 py-2.5">Net</th>
            <th className="text-left px-4 py-2.5">Status</th>
            <th className="text-right px-4 py-2.5">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {rows.length === 0 && (
            <tr><td colSpan={5} className="text-center py-6 text-sm text-ink-500">No payouts here.</td></tr>
          )}
          {rows.map(r => (
            <tr key={r.id}>
              <td className="px-4 py-3 font-mono text-[12px]">{r.seller_id.slice(0, 8)}…</td>
              <td className="px-4 py-3 text-[13px]">
                {new Date(r.period_start).toLocaleDateString("en-IN")} – {new Date(r.period_end).toLocaleDateString("en-IN")}
              </td>
              <td className="px-4 py-3 text-right font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>
                {rupees(r.net)}
              </td>
              <td className="px-4 py-3 text-[13px] font-semibold capitalize">{r.status}</td>
              <td className="px-4 py-3 text-right">
                {r.status === "payable" && (
                  <button
                    type="button"
                    onClick={() => process(r.id)}
                    disabled={pendingId === r.id}
                    className="h-9 px-3 rounded-md bg-orange-500 text-white text-[13px] font-bold hover:bg-orange-600 disabled:opacity-50"
                  >
                    Mark processing
                  </button>
                )}
                {r.status === "processing" && (
                  utrEdit?.id === r.id ? (
                    <span className="inline-flex gap-1">
                      <input
                        value={utrEdit.value}
                        onChange={e => setUtrEdit({ id: r.id, value: e.target.value })}
                        placeholder="UTR"
                        className="w-32 h-9 px-2 border border-ink-200 rounded text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => markPaid(r.id, utrEdit.value)}
                        disabled={!utrEdit.value || pendingId === r.id}
                        className="h-9 px-3 rounded-md bg-success-500 text-white text-[13px] font-bold disabled:opacity-50"
                      >
                        Paid
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setUtrEdit({ id: r.id, value: "" })}
                      className="h-9 px-3 rounded-md border border-ink-300 text-[13px] font-bold hover:bg-ink-100"
                    >
                      Add UTR…
                    </button>
                  )
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
