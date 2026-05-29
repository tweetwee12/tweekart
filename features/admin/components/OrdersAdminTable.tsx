"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { rupees } from "@/lib/format";
import { RejectionDialog } from "./RejectionDialog";

type Row = {
  id: string;
  order_no: string;
  status: string;
  payment_status: string | null;
  payment_method: string;
  total: number;
  placed_at: string | null;
  created_at: string;
  order_type: "b2c" | "b2b";
};

const B2C_STATUSES = ["placed", "confirmed", "packed", "shipped", "delivered", "cancelled"] as const;
const B2B_STATUSES = ["payment_verified", "confirmed", "packed", "shipped", "delivered", "cancelled", "rejected"] as const;

export function OrdersAdminTable({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [overrideTarget, setOverrideTarget] = useState<{ row: Row; next: string } | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  async function applyOverride(row: Row, next: string, reason: string) {
    setPendingId(row.id);
    await fetch(`/api/admin/orders/${row.id}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: row.order_type, next, reason })
    });
    setPendingId(null);
    setOverrideTarget(null);
    router.refresh();
  }

  return (
    <div className="bg-white border border-ink-200 rounded-xl overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
          <tr>
            <th className="text-left px-4 py-2.5">Order</th>
            <th className="text-left px-4 py-2.5">Type</th>
            <th className="text-left px-4 py-2.5">Status</th>
            <th className="text-left px-4 py-2.5">Payment</th>
            <th className="text-right px-4 py-2.5">Total</th>
            <th className="text-left px-4 py-2.5">Placed</th>
            <th className="text-right px-4 py-2.5">Override</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {rows.length === 0 && (
            <tr>
              <td colSpan={7} className="text-center py-6 text-sm text-ink-500">No orders.</td>
            </tr>
          )}
          {rows.map(r => {
            const options = (r.order_type === "b2c" ? B2C_STATUSES : B2B_STATUSES).filter(s => s !== r.status);
            return (
              <tr key={`${r.order_type}-${r.id}`}>
                <td className="px-4 py-3 font-mono text-[12px]">{r.order_no}</td>
                <td className="px-4 py-3">
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${
                    r.order_type === "b2b" ? "bg-b2b-50 text-b2b-500" : "bg-ink-100 text-ink-700"
                  }`}>
                    {r.order_type.toUpperCase()}
                  </span>
                </td>
                <td className="px-4 py-3 text-[13px] font-semibold capitalize">{r.status.replace(/_/g, " ")}</td>
                <td className="px-4 py-3 text-[13px]">{r.payment_status ? `${r.payment_status} · ${r.payment_method}` : r.payment_method}</td>
                <td className="px-4 py-3 text-right font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {rupees(r.total)}
                </td>
                <td className="px-4 py-3 text-[12px] text-ink-600">
                  {r.placed_at ? new Date(r.placed_at).toLocaleDateString("en-IN") : "—"}
                </td>
                <td className="px-4 py-3 text-right">
                  <select
                    onChange={e => {
                      if (e.target.value) setOverrideTarget({ row: r, next: e.target.value });
                      e.target.value = "";
                    }}
                    disabled={pendingId === r.id}
                    className="h-9 px-2 rounded-md border border-ink-200 text-[13px] outline-none focus:border-orange-500"
                    defaultValue=""
                  >
                    <option value="">Override…</option>
                    {options.map(s => (
                      <option key={s} value={s}>
                        → {s.replace(/_/g, " ")}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <RejectionDialog
        open={!!overrideTarget}
        title={`Override ${overrideTarget?.row.order_no} → ${overrideTarget?.next}?`}
        description="Manual status overrides are audit-logged. Explain why this is being applied."
        ctaLabel="Apply override"
        ctaTone="primary"
        onClose={() => setOverrideTarget(null)}
        onConfirm={async reason => {
          if (overrideTarget) await applyOverride(overrideTarget.row, overrideTarget.next, reason);
        }}
      />
    </div>
  );
}
