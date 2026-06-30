"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ShieldOff, ShieldCheck, Loader2 } from "lucide-react";
import { USER_ROLES, type AdminUserRow, type UserRole } from "@/features/admin/users";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";
import { rupees } from "@/lib/format";

const statusBadge: Record<string, string> = {
  active: "bg-success-50 text-success-700",
  suspended: "bg-danger-50 text-danger-700",
  pending: "bg-warning-50 text-warning-700"
};

export function UsersTable({ users }: { users: AdminUserRow[] }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  async function patch(userId: string, body: Record<string, unknown>) {
    setPendingId(userId);
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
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

  if (users.length === 0) {
    return (
      <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
        No users match these filters.
      </div>
    );
  }

  const roleSelect = (u: AdminUserRow) => (
    <select
      value={u.role}
      disabled={pendingId === u.user_id}
      onChange={e => patch(u.user_id, { role: e.target.value as UserRole })}
      className="h-8 px-2 rounded border border-ink-200 text-[13px] font-semibold bg-white"
    >
      {USER_ROLES.map(r => (
        <option key={r} value={r}>{r}</option>
      ))}
    </select>
  );

  const statusBadgeEl = (u: AdminUserRow) => (
    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${statusBadge[u.status] ?? "bg-ink-100 text-ink-600"}`}>
      {u.status}
    </span>
  );

  const actionsEl = (u: AdminUserRow) => {
    if (pendingId === u.user_id) {
      return <Loader2 size={16} className="inline-block animate-spin text-ink-500" />;
    }
    return u.status === "active" ? (
      <button
        type="button"
        onClick={() => {
          const reason = prompt("Reason for suspension?");
          if (reason && reason.trim()) {
            patch(u.user_id, { status: "suspended", reason: reason.trim() });
          }
        }}
        className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-danger-200 text-danger-700 text-[12px] font-bold hover:bg-danger-50"
      >
        <ShieldOff size={14} strokeWidth={2} />
        Suspend
      </button>
    ) : (
      <button
        type="button"
        onClick={() => patch(u.user_id, { status: "active" })}
        className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-success-200 text-success-700 text-[12px] font-bold hover:bg-success-50"
      >
        <ShieldCheck size={14} strokeWidth={2} />
        Reactivate
      </button>
    );
  };

  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {users.map(u => (
          <DataCard key={u.user_id}>
            <DataCardHeader trailing={statusBadgeEl(u)}>
              <div className="font-semibold break-all">{u.email ?? "—"}</div>
              <div className="text-[11px] text-ink-500 font-mono">{u.user_id.slice(0, 8)}…</div>
            </DataCardHeader>
            <DataCardRow label="Role">{roleSelect(u)}</DataCardRow>
            <DataCardRow label="Orders">{u.orders_count}</DataCardRow>
            <DataCardRow label="Spent">
              <span className="font-semibold text-success-700">{rupees(u.total_spent)}</span>
            </DataCardRow>
            <DataCardRow label="Last sign-in">
              {u.last_sign_in_at ? new Date(u.last_sign_in_at).toLocaleString("en-IN") : "—"}
            </DataCardRow>
            <DataCardActions>{actionsEl(u)}</DataCardActions>
          </DataCard>
        ))}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="bg-ink-100 text-ink-600 text-[11px] font-bold uppercase tracking-wider">
          <tr>
            <th className="text-left px-4 py-2.5">User</th>
            <th className="text-left px-4 py-2.5">Role</th>
            <th className="text-left px-4 py-2.5">Status</th>
            <th className="text-right px-4 py-2.5">Orders</th>
            <th className="text-right px-4 py-2.5">Spent</th>
            <th className="text-left px-4 py-2.5">Last sign-in</th>
            <th className="text-right px-4 py-2.5">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {users.map(u => {
            const busy = pendingId === u.user_id;
            return (
              <tr key={u.user_id} className={busy ? "opacity-50" : ""}>
                <td className="px-4 py-3">
                  <div className="font-semibold">{u.email ?? "—"}</div>
                  <div className="text-[11px] text-ink-500 font-mono">{u.user_id.slice(0, 8)}…</div>
                </td>
                <td className="px-4 py-3">{roleSelect(u)}</td>
                <td className="px-4 py-3">{statusBadgeEl(u)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{u.orders_count}</td>
                <td className="px-4 py-3 text-right tabular-nums font-semibold text-success-700">
                  {rupees(u.total_spent)}
                </td>
                <td className="px-4 py-3 text-[12px] text-ink-600">
                  {u.last_sign_in_at ? new Date(u.last_sign_in_at).toLocaleString("en-IN") : "—"}
                </td>
                <td className="px-4 py-3 text-right">{actionsEl(u)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </>
  );
}
