"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { rupees } from "@/lib/format";
import { RejectionDialog } from "./RejectionDialog";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";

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
  sellers: string[];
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

  const sellerCell = (r: Row) => {
    if (r.sellers.length === 0) return <span className="text-ink-400">—</span>;
    if (r.sellers.length === 1) return <span>{r.sellers[0]}</span>;
    return (
      <span title={r.sellers.join(", ")}>
        {r.sellers[0]} <span className="text-ink-500">+{r.sellers.length - 1} more</span>
      </span>
    );
  };

  const typeBadge = (r: Row) => (
    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${
      r.order_type === "b2b" ? "bg-b2b-50 text-b2b-500" : "bg-ink-100 text-ink-700"
    }`}>
      {r.order_type.toUpperCase()}
    </span>
  );

  const overrideSelect = (r: Row) => {
    const options = (r.order_type === "b2c" ? B2C_STATUSES : B2B_STATUSES).filter(s => s !== r.status);
    return (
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
    );
  };

  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {rows.length === 0 && (
          <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">No orders.</div>
        )}
        {rows.map(r => (
          <DataCard key={`m-${r.order_type}-${r.id}`}>
            <DataCardHeader trailing={typeBadge(r)}>
              <Link href={`/admin/orders/${r.id}?type=${r.order_type}`} className="font-mono text-[13px] text-orange-600 font-bold hover:text-orange-700">
                {r.order_no}
              </Link>
            </DataCardHeader>
            <DataCardRow label="Status"><span className="font-semibold capitalize">{r.status.replace(/_/g, " ")}</span></DataCardRow>
            <DataCardRow label="Seller">{sellerCell(r)}</DataCardRow>
            <DataCardRow label="Payment">{r.payment_status ? `${r.payment_status} · ${r.payment_method}` : r.payment_method}</DataCardRow>
            <DataCardRow label="Total"><span className="font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(r.total)}</span></DataCardRow>
            <DataCardRow label="Placed">{r.placed_at ? new Date(r.placed_at).toLocaleDateString("en-IN") : "—"}</DataCardRow>
            <DataCardActions>{overrideSelect(r)}</DataCardActions>
          </DataCard>
        ))}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
      <table className="w-full min-w-[820px] text-sm">
        <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
          <tr>
            <th className="text-left px-4 py-2.5">Order</th>
            <th className="text-left px-4 py-2.5">Type</th>
            <th className="text-left px-4 py-2.5">Seller</th>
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
              <td colSpan={8} className="text-center py-6 text-sm text-ink-500">No orders.</td>
            </tr>
          )}
          {rows.map(r => (
              <tr key={`${r.order_type}-${r.id}`}>
                <td className="px-4 py-3 font-mono text-[12px]">
                  <Link href={`/admin/orders/${r.id}?type=${r.order_type}`} className="text-orange-600 font-bold hover:text-orange-700">
                    {r.order_no}
                  </Link>
                </td>
                <td className="px-4 py-3">{typeBadge(r)}</td>
                <td className="px-4 py-3 text-[13px]">{sellerCell(r)}</td>
                <td className="px-4 py-3 text-[13px] font-semibold capitalize">{r.status.replace(/_/g, " ")}</td>
                <td className="px-4 py-3 text-[13px]">{r.payment_status ? `${r.payment_status} · ${r.payment_method}` : r.payment_method}</td>
                <td className="px-4 py-3 text-right font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {rupees(r.total)}
                </td>
                <td className="px-4 py-3 text-[12px] text-ink-600">
                  {r.placed_at ? new Date(r.placed_at).toLocaleDateString("en-IN") : "—"}
                </td>
                <td className="px-4 py-3 text-right">{overrideSelect(r)}</td>
              </tr>
          ))}
        </tbody>
      </table>
      </div>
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
    </>
  );
}
