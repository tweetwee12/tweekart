"use client";
import { Fragment, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import type { SellerOrder, SellerOrderStatus, SellerReturnStatus } from "../types";
import { OrderStatusBadge } from "./StatusBadge";
import { rupees } from "@/lib/format";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";

const NEXT_BY_STATUS: Record<SellerOrderStatus, { next: SellerOrderStatus; label: string } | null> = {
  placed: { next: "confirmed", label: "Confirm" },
  confirmed: { next: "packed", label: "Mark as packed" },
  packed: { next: "shipped", label: "Mark as shipped" },
  shipped: null,
  delivered: null,
  cancelled: null
};

const RETURN_COPY: Record<SellerReturnStatus, { label: string; tone: string } | null> = {
  none:      null,
  requested: { label: "Return requested", tone: "bg-warning-50 text-warning-700" },
  approved:  { label: "Return approved",  tone: "bg-warning-50 text-warning-700" },
  received:  { label: "Return received",  tone: "bg-info-50 text-info-700" },
  refunded:  { label: "Refunded",         tone: "bg-danger-50 text-danger-700" },
  rejected:  { label: "Return rejected",  tone: "bg-ink-100 text-ink-700" }
};

export function OrdersTable({ items, suspended }: { items: SellerOrder[]; suspended: boolean }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  function toggle(id: string) {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function advance(orderId: string, next: SellerOrderStatus) {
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

  const returnTagEl = (o: SellerOrder) => {
    const returnTag = RETURN_COPY[o.return_status];
    if (!returnTag) return null;
    return (
      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-pill inline-flex items-center gap-1 ${returnTag.tone}`}>
        <RotateCcw size={10} strokeWidth={2} />
        {returnTag.label}
      </span>
    );
  };

  const actionButton = (o: SellerOrder) => {
    const action = NEXT_BY_STATUS[o.status];
    const blockedByReturn = o.return_status !== "none" && o.return_status !== "rejected";
    if (!action || blockedByReturn) return <span className="text-[12px] text-ink-500">—</span>;
    return (
      <button
        type="button"
        disabled={suspended || pendingId === o.order_id}
        onClick={() => advance(o.order_id, action.next)}
        className="px-3 h-9 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange disabled:opacity-50 disabled:cursor-not-allowed hover:bg-orange-600"
      >
        {pendingId === o.order_id ? "…" : action.label}
      </button>
    );
  };

  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {error && <p className="text-sm text-danger-700 font-semibold">{error}</p>}
        {items.map(o => (
          <DataCard key={`m-${o.order_id}`}>
            <DataCardHeader trailing={<OrderStatusBadge status={o.status} />}>
              <Link href={`/seller/orders/${o.order_id}`} className="font-mono text-[12px] text-orange-600 font-bold hover:text-orange-700">
                {o.order_no}
              </Link>
              <div className="text-[11px] text-ink-500 mt-0.5">{new Date(o.placed_at).toLocaleDateString("en-IN")}</div>
            </DataCardHeader>
            <DataCardRow label="Items">
              <div className="text-right">
                {o.items.map(line => (
                  <div key={line.id}>
                    {line.product_name}
                    {line.variant_attributes && (
                      <span className="text-ink-500">
                        {" "}({Object.values(line.variant_attributes).join(", ")})
                      </span>
                    )}{" "}
                    <span className="text-ink-500">× {line.qty}</span>
                  </div>
                ))}
              </div>
            </DataCardRow>
            <DataCardRow label="Revenue">
              <span className="font-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(o.total_for_seller)}</span>
            </DataCardRow>
            <DataCardRow label="Ships to">{o.buyer_city}</DataCardRow>
            {returnTagEl(o) && <DataCardRow label="Return">{returnTagEl(o)}</DataCardRow>}
            <DataCardActions>{actionButton(o)}</DataCardActions>
          </DataCard>
        ))}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
      {error && <p className="px-4 pt-3 text-sm text-danger-700 font-semibold">{error}</p>}
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
          <tr>
            <th className="text-left px-4 py-2.5 w-8"></th>
            <th className="text-left px-4 py-2.5">Order</th>
            <th className="text-left px-4 py-2.5">Items</th>
            <th className="text-right px-4 py-2.5">Revenue</th>
            <th className="text-left px-4 py-2.5">Status</th>
            <th className="text-left px-4 py-2.5">Ships to</th>
            <th className="text-right px-4 py-2.5">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {items.map(o => {
            const action = NEXT_BY_STATUS[o.status];
            const isPending = pendingId === o.order_id;
            const isOpen = expanded.has(o.order_id);
            const returnTag = RETURN_COPY[o.return_status];
            const blockedByReturn = o.return_status !== "none" && o.return_status !== "rejected";
            return (
              <Fragment key={o.order_id}>
                <tr className="align-top">
                  <td className="px-4 py-3">
                    {o.items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => toggle(o.order_id)}
                        aria-label={isOpen ? "Collapse items" : "Expand items"}
                        className="text-ink-500 hover:text-ink-700"
                      >
                        {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </button>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Link
                      href={`/seller/orders/${o.order_id}`}
                      className="font-mono text-[12px] text-orange-600 font-bold hover:text-orange-700"
                    >
                      {o.order_no}
                    </Link>
                    <div className="text-[11px] text-ink-500 mt-0.5">
                      {new Date(o.placed_at).toLocaleDateString("en-IN")}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-semibold">
                    {o.items[0].product_name}
                    {o.items[0].variant_attributes && (
                      <span className="text-[12px] text-ink-500 font-normal">
                        {" "}({Object.values(o.items[0].variant_attributes).join(", ")})
                      </span>
                    )}
                    {o.items.length > 1 && (
                      <span className="text-[12px] text-ink-500 font-normal"> + {o.items.length - 1} more</span>
                    )}
                  </td>
                  <td
                    className="px-4 py-3 text-right font-semibold"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {rupees(o.total_for_seller)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col gap-1 items-start">
                      <OrderStatusBadge status={o.status} />
                      {returnTag && (
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-pill inline-flex items-center gap-1 ${returnTag.tone}`}>
                          <RotateCcw size={10} strokeWidth={2} />
                          {returnTag.label}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-ink-700">{o.buyer_city}</td>
                  <td className="px-4 py-3 text-right">
                    {action && !blockedByReturn ? (
                      <button
                        type="button"
                        disabled={suspended || isPending}
                        onClick={() => advance(o.order_id, action.next)}
                        className="px-3 h-9 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange disabled:opacity-50 disabled:cursor-not-allowed hover:bg-orange-600"
                      >
                        {isPending ? "…" : action.label}
                      </button>
                    ) : (
                      <span className="text-[12px] text-ink-500">—</span>
                    )}
                  </td>
                </tr>
                {isOpen && o.items.length > 1 && (
                  <tr className="bg-[var(--bg-page)]">
                    <td></td>
                    <td colSpan={6} className="px-4 py-3">
                      <table className="w-full text-[13px]">
                        <tbody className="divide-y divide-ink-100">
                          {o.items.map(line => (
                            <tr key={line.id}>
                              <td className="py-1.5 pr-3 text-ink-700">
                                {line.product_name}
                                {line.variant_attributes && (
                                  <span className="text-ink-500">
                                    {" "}({Object.values(line.variant_attributes).join(", ")})
                                  </span>
                                )}
                              </td>
                              <td className="py-1.5 px-3 text-right text-ink-600" style={{ fontVariantNumeric: "tabular-nums" }}>
                                × {line.qty}
                              </td>
                              <td className="py-1.5 pl-3 text-right font-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>
                                {rupees(line.line_total)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      </div>
    </>
  );
}
