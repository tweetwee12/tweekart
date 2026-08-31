import { rupees } from "@/lib/format";
import type { SellerReturn, SellerReturnStatus } from "../types";
import { DataCard, DataCardList, DataCardHeader, DataCardRow } from "@/components/DataCard";

const STATUS_COPY: Record<Exclude<SellerReturnStatus, "none">, { label: string; bg: string; text: string }> = {
  requested: { label: "Requested", bg: "bg-warning-50", text: "text-warning-700" },
  approved: { label: "Approved", bg: "bg-warning-50", text: "text-warning-700" },
  received: { label: "Received", bg: "bg-info-50", text: "text-info-700" },
  refunded: { label: "Refunded", bg: "bg-danger-50", text: "text-danger-700" },
  rejected: { label: "Rejected", bg: "bg-ink-100", text: "text-ink-500" }
};

function ReturnStatusBadge({ status }: { status: Exclude<SellerReturnStatus, "none"> }) {
  const s = STATUS_COPY[status];
  return <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${s.bg} ${s.text}`}>{s.label}</span>;
}

const date = (iso: string) => new Date(iso).toLocaleDateString("en-IN");

export function ReturnsTable({ items }: { items: SellerReturn[] }) {
  if (items.length === 0) {
    return (
      <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-ink-500 text-sm">
        No returns raised on your orders.
      </div>
    );
  }

  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {items.map(r => (
          <DataCard key={`m-${r.id}`}>
            <DataCardHeader trailing={<ReturnStatusBadge status={r.status} />}>
              <div className="font-mono text-[12px] text-ink-700">{r.order_no}</div>
              <div className="text-[11px] text-ink-500 mt-0.5">{date(r.created_at)}</div>
            </DataCardHeader>
            <DataCardRow label="Items">
              <div className="text-right">
                {r.items.map(line => (
                  <div key={line.id}>
                    {line.product_name} <span className="text-ink-500">× {line.qty}</span>
                  </div>
                ))}
              </div>
            </DataCardRow>
            <DataCardRow label="Reason">{r.reason}</DataCardRow>
            <DataCardRow label="Your revenue">
              <span className="font-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>
                {rupees(r.total_for_seller)}
              </span>
            </DataCardRow>
            <DataCardRow label="Order refund">
              {r.refund_amount != null ? (
                <span style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(r.refund_amount)}</span>
              ) : (
                <span className="text-ink-500">—</span>
              )}
            </DataCardRow>
          </DataCard>
        ))}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
            <tr>
              <th className="text-left px-4 py-2.5">Order</th>
              <th className="text-left px-4 py-2.5">Items</th>
              <th className="text-left px-4 py-2.5">Reason</th>
              <th className="text-right px-4 py-2.5">Your revenue</th>
              <th className="text-right px-4 py-2.5">Order refund</th>
              <th className="text-left px-4 py-2.5">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {items.map(r => (
              <tr key={r.id} className="align-top">
                <td className="px-4 py-3">
                  <div className="font-mono text-[12px] text-ink-700">{r.order_no}</div>
                  <div className="text-[11px] text-ink-500 mt-0.5">{date(r.created_at)}</div>
                </td>
                <td className="px-4 py-3 font-semibold">
                  {r.items[0]?.product_name}
                  {r.items.length > 1 && (
                    <span className="text-[12px] text-ink-500 font-normal"> + {r.items.length - 1} more</span>
                  )}
                </td>
                <td className="px-4 py-3 text-ink-700">{r.reason}</td>
                <td className="px-4 py-3 text-right font-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {rupees(r.total_for_seller)}
                </td>
                <td className="px-4 py-3 text-right text-ink-700" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {r.refund_amount != null ? rupees(r.refund_amount) : <span className="text-ink-500">—</span>}
                </td>
                <td className="px-4 py-3">
                  <ReturnStatusBadge status={r.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
