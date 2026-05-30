"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";

type Row = {
  user_id: string;
  email: string | null;
  status: "pending" | "verified";
  applied_at: string;
};

export function B2BApplicationsTable({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  async function decide(userId: string, decision: "verify" | "reject", reason?: string) {
    setPendingId(userId);
    try {
      const res = await fetch(`/api/admin/b2b/${userId}/decide`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision, reason })
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) {
        alert(`Failed: ${out.reason ?? res.statusText}`);
      } else {
        startTransition(() => router.refresh());
      }
    } finally {
      setPendingId(null);
    }
  }

  if (rows.length === 0) {
    return (
      <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
        Nothing here.
      </div>
    );
  }

  const statusBadge = (r: Row) => (
    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${
      r.status === "verified" ? "bg-success-50 text-success-700" : "bg-warning-50 text-warning-700"
    }`}>
      {r.status}
    </span>
  );

  const actionsCell = (r: Row) => {
    const busy = pendingId === r.user_id;
    if (busy) return <Loader2 size={16} className="inline-block animate-spin text-ink-500" />;
    if (r.status !== "pending") return <span className="text-[12px] text-ink-500">—</span>;
    return (
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => decide(r.user_id, "verify")}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded bg-success-50 border border-success-200 text-success-700 text-[12px] font-bold hover:bg-success-100"
        >
          <CheckCircle2 size={14} strokeWidth={2} />
          Verify
        </button>
        <button
          type="button"
          onClick={() => {
            const reason = prompt("Reason for rejection? (Buyer's role will be downgraded to customer.)");
            if (reason && reason.trim()) decide(r.user_id, "reject", reason.trim());
          }}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-danger-200 text-danger-700 text-[12px] font-bold hover:bg-danger-50"
        >
          <XCircle size={14} strokeWidth={2} />
          Reject
        </button>
      </div>
    );
  };

  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {rows.map(r => (
          <DataCard key={`m-${r.user_id}`}>
            <DataCardHeader trailing={statusBadge(r)}>
              <div className="font-semibold break-all">{r.email ?? "—"}</div>
              <div className="text-[11px] text-ink-500 font-mono">{r.user_id.slice(0, 8)}…</div>
            </DataCardHeader>
            <DataCardRow label="Applied">{new Date(r.applied_at).toLocaleString("en-IN")}</DataCardRow>
            {r.status === "pending" && <DataCardActions>{actionsCell(r)}</DataCardActions>}
          </DataCard>
        ))}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-ink-100 text-ink-600 text-[11px] font-bold uppercase tracking-wider">
          <tr>
            <th className="text-left px-4 py-2.5">Account</th>
            <th className="text-left px-4 py-2.5">Applied</th>
            <th className="text-left px-4 py-2.5">Status</th>
            <th className="text-right px-4 py-2.5">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {rows.map(r => {
            const busy = pendingId === r.user_id;
            return (
              <tr key={r.user_id} className={busy ? "opacity-50" : ""}>
                <td className="px-4 py-3">
                  <div className="font-semibold">{r.email ?? "—"}</div>
                  <div className="text-[11px] text-ink-500 font-mono">{r.user_id.slice(0, 8)}…</div>
                </td>
                <td className="px-4 py-3 text-[12px] text-ink-600 whitespace-nowrap">
                  {new Date(r.applied_at).toLocaleString("en-IN")}
                </td>
                <td className="px-4 py-3">{statusBadge(r)}</td>
                <td className="px-4 py-3 text-right">
                  <div className="flex justify-end">{actionsCell(r)}</div>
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
