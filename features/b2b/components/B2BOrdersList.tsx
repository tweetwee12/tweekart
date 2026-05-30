import Link from "next/link";
import { Download } from "lucide-react";
import { rupees } from "@/lib/format";
import { ReorderButton } from "./ReorderButton";
import type { B2BOrderListItem } from "../portal";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";

const STATUS_TONE: Record<string, { bg: string; text: string; label: string }> = {
  verification_pending: { bg: "bg-warning-50", text: "text-warning-700", label: "Verifying receipt" },
  payment_verified: { bg: "bg-info-50", text: "text-info-700", label: "Payment verified" },
  confirmed: { bg: "bg-info-50", text: "text-info-700", label: "Confirmed" },
  packed: { bg: "bg-info-50", text: "text-info-700", label: "Packed" },
  shipped: { bg: "bg-info-50", text: "text-info-700", label: "Shipped" },
  delivered: { bg: "bg-success-50", text: "text-success-700", label: "Delivered" },
  rejected: { bg: "bg-danger-50", text: "text-danger-700", label: "Rejected" },
  cancelled: { bg: "bg-ink-100", text: "text-ink-500", label: "Cancelled" }
};

function Badge({ status }: { status: string }) {
  const s = STATUS_TONE[status] ?? { bg: "bg-ink-100", text: "text-ink-700", label: status };
  return <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${s.bg} ${s.text}`}>{s.label}</span>;
}

export function B2BOrdersList({ items }: { items: B2BOrderListItem[] }) {
  if (items.length === 0) {
    return (
      <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
        No B2B orders yet. Browse the catalog to place your first bulk order.
      </div>
    );
  }
  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {items.map(o => (
          <DataCard key={`m-${o.id}`}>
            <DataCardHeader trailing={<Badge status={o.status} />}>
              <div className="font-mono text-[12px] text-ink-700">{o.order_no}</div>
              <div className="text-[11px] text-ink-500 mt-0.5">{new Date(o.submitted_at).toLocaleDateString("en-IN")}</div>
            </DataCardHeader>
            <DataCardRow label="Items">
              <div className="text-right">
                <div className="font-semibold text-[13px]">{o.preview_name}</div>
                {o.item_count > 1 && <div className="text-[12px] text-ink-500">+ {o.item_count - 1} more</div>}
              </div>
            </DataCardRow>
            <DataCardRow label="Total"><span className="font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(o.total)}</span></DataCardRow>
            <DataCardActions>
              <Link
                href={`/b2b/orders/${o.id}/invoice`}
                className="inline-flex items-center gap-1 text-[13px] font-bold text-b2b-500 hover:text-navy-800"
              >
                <Download size={14} strokeWidth={1.75} /> Invoice
              </Link>
              <ReorderButton orderId={o.id} />
            </DataCardActions>
          </DataCard>
        ))}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
          <tr>
            <th className="text-left px-4 py-2.5">Order</th>
            <th className="text-left px-4 py-2.5">Items</th>
            <th className="text-right px-4 py-2.5">Total</th>
            <th className="text-left px-4 py-2.5">Status</th>
            <th className="text-left px-4 py-2.5">Placed</th>
            <th className="text-right px-4 py-2.5">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {items.map(o => (
            <tr key={o.id}>
              <td className="px-4 py-3 font-mono text-[12px] text-ink-700">{o.order_no}</td>
              <td className="px-4 py-3">
                <div className="font-semibold text-[13px]">{o.preview_name}</div>
                {o.item_count > 1 && (
                  <div className="text-[12px] text-ink-500 mt-0.5">+ {o.item_count - 1} more</div>
                )}
              </td>
              <td
                className="px-4 py-3 text-right font-bold"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {rupees(o.total)}
              </td>
              <td className="px-4 py-3">
                <Badge status={o.status} />
              </td>
              <td className="px-4 py-3 text-[12px] text-ink-600">
                {new Date(o.submitted_at).toLocaleDateString("en-IN")}
              </td>
              <td className="px-4 py-3 text-right">
                <div className="flex items-center justify-end gap-2">
                  <Link
                    href={`/b2b/orders/${o.id}/invoice`}
                    className="inline-flex items-center gap-1 text-[13px] font-bold text-b2b-500 hover:text-navy-800"
                  >
                    <Download size={14} strokeWidth={1.75} /> Invoice
                  </Link>
                  <ReorderButton orderId={o.id} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </>
  );
}
