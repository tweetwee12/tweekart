"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pause, Play, Percent } from "lucide-react";
import { RejectionDialog } from "./RejectionDialog";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";

type Row = {
  user_id: string;
  business_name: string;
  commission_pct: number;
  profile: { status: "active" | "suspended" } | null;
};

export function SellersTable({ sellers }: { sellers: Row[] }) {
  const router = useRouter();
  const [suspendTarget, setSuspendTarget] = useState<Row | null>(null);
  const [editingCommission, setEditingCommission] = useState<string | null>(null);
  const [commissionValue, setCommissionValue] = useState<string>("");
  const [pendingId, setPendingId] = useState<string | null>(null);

  async function setCommission(userId: string) {
    setPendingId(userId);
    await fetch(`/api/admin/sellers/${userId}/commission`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pct: Number(commissionValue) })
    });
    setEditingCommission(null);
    setPendingId(null);
    router.refresh();
  }

  async function toggleSuspend(userId: string, suspend: boolean, reason?: string) {
    setPendingId(userId);
    await fetch(`/api/admin/sellers/${userId}/suspend`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ suspended: suspend, reason: reason ?? "" })
    });
    setPendingId(null);
    setSuspendTarget(null);
    router.refresh();
  }

  const statusBadge = (suspended: boolean) => (
    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${
      suspended ? "bg-danger-50 text-danger-700" : "bg-success-50 text-success-700"
    }`}>
      {suspended ? "Suspended" : "Active"}
    </span>
  );

  const commissionCell = (s: Row) =>
    editingCommission === s.user_id ? (
      <div className="inline-flex items-center gap-1">
        <input
          type="number"
          min={0}
          max={100}
          step="0.1"
          defaultValue={s.commission_pct}
          onChange={e => setCommissionValue(e.target.value)}
          className="w-20 h-8 px-2 border border-ink-200 rounded text-sm text-right"
        />
        <button
          type="button"
          onClick={() => setCommission(s.user_id)}
          disabled={pendingId === s.user_id}
          className="text-[12px] font-bold text-orange-600 hover:text-orange-700 px-2"
        >
          Save
        </button>
        <button type="button" onClick={() => setEditingCommission(null)} className="text-[12px] text-ink-500 px-2">
          Cancel
        </button>
      </div>
    ) : (
      <button
        type="button"
        onClick={() => {
          setEditingCommission(s.user_id);
          setCommissionValue(String(s.commission_pct));
        }}
        className="inline-flex items-center gap-1 text-[13px] font-bold text-orange-600 hover:text-orange-700"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        <Percent size={12} strokeWidth={1.75} />
        {s.commission_pct}%
      </button>
    );

  const actionCell = (s: Row, suspended: boolean) =>
    suspended ? (
      <button
        type="button"
        onClick={() => toggleSuspend(s.user_id, false)}
        className="inline-flex items-center gap-1 h-9 px-3 rounded-md bg-success-500 text-white text-[13px] font-bold hover:bg-success-700"
      >
        <Play size={14} strokeWidth={1.75} /> Unsuspend
      </button>
    ) : (
      <button
        type="button"
        onClick={() => setSuspendTarget(s)}
        className="inline-flex items-center gap-1 h-9 px-3 rounded-md border border-danger-500 text-danger-700 text-[13px] font-bold hover:bg-danger-50"
      >
        <Pause size={14} strokeWidth={1.75} /> Suspend
      </button>
    );

  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {sellers.length === 0 && (
          <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">No sellers yet.</div>
        )}
        {sellers.map(s => {
          const suspended = s.profile?.status === "suspended";
          return (
            <DataCard key={`m-${s.user_id}`}>
              <DataCardHeader trailing={statusBadge(suspended)}>
                <div className="font-semibold">{s.business_name}</div>
                <div className="font-mono text-[11px] text-ink-500 break-all">{s.user_id}</div>
              </DataCardHeader>
              <DataCardRow label="Commission">{commissionCell(s)}</DataCardRow>
              <DataCardActions>{actionCell(s, suspended)}</DataCardActions>
            </DataCard>
          );
        })}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
          <tr>
            <th className="text-left px-4 py-2.5">Seller</th>
            <th className="text-left px-4 py-2.5">Status</th>
            <th className="text-right px-4 py-2.5">Commission</th>
            <th className="text-right px-4 py-2.5">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {sellers.length === 0 && (
            <tr>
              <td colSpan={4} className="text-center py-6 text-sm text-ink-500">
                No sellers yet.
              </td>
            </tr>
          )}
          {sellers.map(s => {
            const suspended = s.profile?.status === "suspended";
            return (
              <tr key={s.user_id}>
                <td className="px-4 py-3">
                  <div className="font-semibold">{s.business_name}</div>
                  <div className="font-mono text-[12px] text-ink-500">{s.user_id}</div>
                </td>
                <td className="px-4 py-3">{statusBadge(suspended)}</td>
                <td className="px-4 py-3 text-right">{commissionCell(s)}</td>
                <td className="px-4 py-3 text-right">{actionCell(s, suspended)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      <RejectionDialog
        open={!!suspendTarget}
        title={`Suspend ${suspendTarget?.business_name ?? ""}?`}
        description="This blocks the seller from all write actions. The reason is audit-logged and shown internally."
        ctaLabel="Suspend seller"
        onClose={() => setSuspendTarget(null)}
        onConfirm={async reason => {
          if (suspendTarget) await toggleSuspend(suspendTarget.user_id, true, reason);
        }}
      />
    </>
  );
}
