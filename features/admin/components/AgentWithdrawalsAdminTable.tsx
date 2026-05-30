"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { RejectionDialog } from "./RejectionDialog";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";

type Row = {
  id: string;
  agent_id: string;
  amount: number;
  destination: { kind: "upi"; vpa: string } | { kind: "bank"; account_number: string; ifsc: string; beneficiary_name: string };
  status: "pending" | "approved" | "rejected" | "paid";
  requested_at: string;
};

export function AgentWithdrawalsAdminTable({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [rejectTarget, setRejectTarget] = useState<Row | null>(null);
  const [utrEdit, setUtrEdit] = useState<{ id: string; value: string } | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  async function decide(id: string, action: "approve" | "reject" | "mark_paid", reason?: string, utr?: string) {
    setPendingId(id);
    await fetch(`/api/admin/agent-withdrawals/${id}/decide`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, reason, utr })
    });
    setPendingId(null);
    setRejectTarget(null);
    setUtrEdit(null);
    router.refresh();
  }

  const destinationCell = (r: Row) =>
    r.destination.kind === "upi" ? (
      <>UPI · <span className="font-mono">{r.destination.vpa}</span></>
    ) : (
      <>Bank · <span className="font-mono">{r.destination.account_number}</span></>
    );

  const actionCell = (r: Row) => (
    <>
      {r.status === "pending" && (
        <span className="inline-flex gap-1">
          <button
            type="button"
            onClick={() => decide(r.id, "approve")}
            disabled={pendingId === r.id}
            className="h-9 px-3 rounded-md bg-success-500 text-white text-[13px] font-bold disabled:opacity-50 hover:bg-success-700"
          >
            Approve
          </button>
          <button
            type="button"
            onClick={() => setRejectTarget(r)}
            disabled={pendingId === r.id}
            className="h-9 px-3 rounded-md border border-danger-500 text-danger-700 text-[13px] font-bold disabled:opacity-50 hover:bg-danger-50"
          >
            Reject…
          </button>
        </span>
      )}
      {r.status === "approved" && (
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
              onClick={() => decide(r.id, "mark_paid", undefined, utrEdit.value)}
              disabled={!utrEdit.value}
              className="h-9 px-3 rounded-md bg-orange-500 text-white text-[13px] font-bold disabled:opacity-50"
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
    </>
  );

  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {rows.length === 0 && (
          <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">No withdrawals here.</div>
        )}
        {rows.map(r => (
          <DataCard key={`m-${r.id}`}>
            <DataCardHeader trailing={<span className="text-[13px] font-semibold capitalize">{r.status}</span>}>
              <div className="font-mono text-[12px] text-ink-700">{r.agent_id.slice(0, 8)}…</div>
            </DataCardHeader>
            <DataCardRow label="Destination">{destinationCell(r)}</DataCardRow>
            <DataCardRow label="Amount">
              <span className="font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>{r.amount.toLocaleString("en-IN")} coins</span>
            </DataCardRow>
            {(r.status === "pending" || r.status === "approved") && <DataCardActions>{actionCell(r)}</DataCardActions>}
          </DataCard>
        ))}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
          <tr>
            <th className="text-left px-4 py-2.5">Agent</th>
            <th className="text-left px-4 py-2.5">Destination</th>
            <th className="text-right px-4 py-2.5">Amount</th>
            <th className="text-left px-4 py-2.5">Status</th>
            <th className="text-right px-4 py-2.5">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {rows.length === 0 && (
            <tr><td colSpan={5} className="text-center py-6 text-sm text-ink-500">No withdrawals here.</td></tr>
          )}
          {rows.map(r => (
            <tr key={r.id}>
              <td className="px-4 py-3 font-mono text-[12px]">{r.agent_id.slice(0, 8)}…</td>
              <td className="px-4 py-3 text-[13px]">{destinationCell(r)}</td>
              <td className="px-4 py-3 text-right font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>
                {r.amount.toLocaleString("en-IN")} coins
              </td>
              <td className="px-4 py-3 text-[13px] font-semibold capitalize">{r.status}</td>
              <td className="px-4 py-3 text-right">{actionCell(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <RejectionDialog
        open={!!rejectTarget}
        title="Reject withdrawal?"
        description="The pending hold is reversed and the agent's balance is restored."
        ctaLabel="Reject"
        onClose={() => setRejectTarget(null)}
        onConfirm={async reason => {
          if (rejectTarget) await decide(rejectTarget.id, "reject", reason);
        }}
      />
    </>
  );
}
