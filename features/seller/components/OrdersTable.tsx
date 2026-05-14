"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { SellerOrderItem } from "../types";
import { OrderStatusBadge } from "./StatusBadge";
import { rupees } from "@/lib/format";

const NEXT_BY_STATUS: Record<SellerOrderItem["status"], { next: SellerOrderItem["status"]; label: string } | null> = {
  placed: { next: "confirmed", label: "Confirm" },
  confirmed: { next: "packed", label: "Mark as packed" },
  packed: { next: "shipped", label: "Mark as shipped" },
  shipped: null,
  delivered: null,
  cancelled: null
};

export function OrdersTable({ items, suspended }: { items: SellerOrderItem[]; suspended: boolean }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function advance(orderId: string, next: SellerOrderItem["status"]) {
    setPendingId(orderId);
    setError(null);
    const res = await fetch(`/api/seller/orders/${orderId}/fulfill`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ next })
    });
    const data = await res.json();
    setPendingId(null);
    if (!data.ok) {
      setError(data.reason === "transition_blocked" ? "That transition isn't allowed right now" : "Couldn't update");
      return;
    }
    router.refresh();
  }

  if (items.length === 0) {
    return (
      <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-ink-500 text-sm">
        No orders yet.
      </div>
    );
  }

  return (
    <div className="bg-white border border-ink-200 rounded-xl overflow-hidden">
      {error && <p className="px-4 pt-3 text-sm text-danger-700 font-semibold">{error}</p>}
      <table className="w-full text-sm">
        <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
          <tr>
            <th className="text-left px-4 py-2.5">Order</th>
            <th className="text-left px-4 py-2.5">Item</th>
            <th className="text-right px-4 py-2.5">Qty</th>
            <th className="text-right px-4 py-2.5">Revenue</th>
            <th className="text-left px-4 py-2.5">Status</th>
            <th className="text-left px-4 py-2.5">Ships to</th>
            <th className="text-right px-4 py-2.5">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {items.map(it => {
            const action = NEXT_BY_STATUS[it.status];
            const isPending = pendingId === it.order_id;
            return (
              <tr key={it.id}>
                <td className="px-4 py-3 font-mono text-[12px] text-ink-600">{it.order_no}</td>
                <td className="px-4 py-3 font-semibold">{it.product_name}</td>
                <td className="px-4 py-3 text-right" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {it.qty}
                </td>
                <td
                  className="px-4 py-3 text-right font-semibold"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {rupees(it.line_total)}
                </td>
                <td className="px-4 py-3">
                  <OrderStatusBadge status={it.status} />
                </td>
                <td className="px-4 py-3 text-ink-700">{it.buyer_city}</td>
                <td className="px-4 py-3 text-right">
                  {action ? (
                    <button
                      type="button"
                      disabled={suspended || isPending}
                      onClick={() => advance(it.order_id, action.next)}
                      className="px-3 h-9 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange disabled:opacity-50 disabled:cursor-not-allowed hover:bg-orange-600"
                    >
                      {isPending ? "…" : action.label}
                    </button>
                  ) : (
                    <span className="text-[12px] text-ink-500">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
