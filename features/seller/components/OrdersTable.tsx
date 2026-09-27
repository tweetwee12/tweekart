"use client";
import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, Printer, RotateCcw } from "lucide-react";
import type { SellerOrder, SellerOrderStatus, SellerReturnStatus } from "../types";
import { OrderStatusBadge } from "./StatusBadge";
import { rupees, variantSummary } from "@/lib/format";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";

type Step = { next: SellerOrderStatus; label: string } | null;

// Mirrors sellerTransitions() (features/shipping/consignments.ts). With Ekart
// connected only accepting is manual here; "Ready to ship" opens the order,
// where the Ekart booking, its label and any refusal are shown.
const COURIER_MANAGED: Record<SellerOrderStatus, Step> = {
  placed: { next: "confirmed", label: "Accept" },
  confirmed: null,
  packed: null,
  shipped: null,
  delivered: null,
  cancelled: null
};

const MANUAL: Record<SellerOrderStatus, Step> = {
  placed: { next: "confirmed", label: "Accept" },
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

export function OrdersTable({
  items,
  suspended,
  courierManaged = false
}: {
  items: SellerOrder[];
  suspended: boolean;
  /** Ekart is connected: past "accepted", the courier moves the parcel. */
  courierManaged?: boolean;
}) {
  const router = useRouter();
  const NEXT_BY_STATUS = courierManaged ? COURIER_MANAGED : MANUAL;
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  // Orders ticked for label printing. A cancelled order has no parcel, so it is
  // never selectable — see `labellable` below.
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const labellable = useMemo(() => items.filter(o => o.status !== "cancelled"), [items]);
  const selectedIds = useMemo(
    () => labellable.filter(o => selected.has(o.order_id)).map(o => o.order_id),
    [labellable, selected]
  );
  const allSelected = labellable.length > 0 && selectedIds.length === labellable.length;

  function toggleSelected(id: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(labellable.map(o => o.order_id)));
  }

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

  // Accepted, not yet booked: the next step is the Ekart booking on the order page.
  const readyToShip = (o: SellerOrder) =>
    courierManaged && o.status === "confirmed" && (o.return_status === "none" || o.return_status === "rejected") ? (
      <Link
        href={`/seller/orders/${o.order_id}`}
        className="px-3 h-9 inline-flex items-center rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange hover:bg-orange-600"
      >
        Ready to ship
      </Link>
    ) : null;

  const actionButton = (o: SellerOrder) => {
    const action = NEXT_BY_STATUS[o.status];
    const blockedByReturn = o.return_status !== "none" && o.return_status !== "rejected";
    const ship = readyToShip(o);
    if (ship) return ship;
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

  const labelsHref = `/seller/orders/labels?ids=${selectedIds.join(",")}`;

  return (
    <>
      {/* Bulk action bar. Sticky rather than fixed so it rides above the list
          while the seller works down a long day's orders, ticking as they go.
          top-20 parks it just under the panel's 64px top bar, which is sticky
          too — anything less and the bar slides behind it. */}
      {selectedIds.length > 0 && (
        <div className="sticky top-20 z-20 flex flex-wrap items-center justify-between gap-3 bg-navy-800 text-white rounded-xl px-4 py-2.5 shadow-md">
          <span className="text-[13px] font-semibold">
            {selectedIds.length} {selectedIds.length === 1 ? "order" : "orders"} selected
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="h-9 px-3 rounded-md text-[13px] font-semibold text-white/80 hover:text-white"
            >
              Clear
            </button>
            {courierManaged ? (
              <>
                <Link
                  href={labelsHref}
                  className="h-9 px-3 inline-flex items-center gap-1.5 rounded-md border border-white/30 text-white text-[13px] font-bold hover:bg-white/10"
                >
                  Packing slips
                </Link>
                {/* Ekart's own label, the one its rider scans. Only booked
                    parcels have one; the route leaves the rest out. */}
                <a
                  href={`/api/seller/shipments/labels?orders=${selectedIds.join(",")}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-3 inline-flex items-center gap-1.5 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange hover:bg-orange-600"
                >
                  <Printer size={15} strokeWidth={1.75} /> Ekart labels
                </a>
              </>
            ) : (
              <Link
                href={labelsHref}
                className="h-9 px-3 inline-flex items-center gap-1.5 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange hover:bg-orange-600"
              >
                <Printer size={15} strokeWidth={1.75} /> Print labels
              </Link>
            )}
          </div>
        </div>
      )}

      {/* Mobile: stacked cards */}
      <DataCardList>
        {error && <p className="text-sm text-danger-700 font-semibold">{error}</p>}
        {items.map(o => (
          <DataCard key={`m-${o.order_id}`}>
            <DataCardHeader trailing={<OrderStatusBadge status={o.status} />}>
              <div className="flex items-start gap-2.5">
                {o.status !== "cancelled" && (
                  <SelectBox
                    checked={selected.has(o.order_id)}
                    onChange={() => toggleSelected(o.order_id)}
                    label={`Select order ${o.order_no} for labels`}
                    className="mt-0.5"
                  />
                )}
                <div className="min-w-0">
                  <Link href={`/seller/orders/${o.order_id}`} className="font-mono text-[12px] text-orange-600 font-bold hover:text-orange-700">
                    {o.order_no}
                  </Link>
                  <div className="text-[11px] text-ink-500 mt-0.5">{new Date(o.placed_at).toLocaleDateString("en-IN")}</div>
                </div>
              </div>
            </DataCardHeader>
            <DataCardRow label="Items">
              <div className="text-right">
                {o.items.map(line => (
                  <div key={line.id}>
                    {line.product_name}
                    {variantSummary(line.variant_attributes) && (
                      <span className="text-ink-500">
                        {" "}&middot; {variantSummary(line.variant_attributes)}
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
            <th className="text-left pl-4 pr-1 py-2.5 w-8">
              {labellable.length > 0 && (
                <SelectBox
                  checked={allSelected}
                  onChange={toggleAll}
                  label={allSelected ? "Clear label selection" : "Select every order on this page for labels"}
                />
              )}
            </th>
            <th className="text-left px-2 py-2.5 w-8"></th>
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
                  <td className="pl-4 pr-1 py-3">
                    {o.status !== "cancelled" && (
                      <SelectBox
                        checked={selected.has(o.order_id)}
                        onChange={() => toggleSelected(o.order_id)}
                        label={`Select order ${o.order_no} for labels`}
                      />
                    )}
                  </td>
                  <td className="px-2 py-3">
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
                    {variantSummary(o.items[0].variant_attributes) && (
                      <span className="text-[12px] text-ink-500 font-normal">
                        {" "}&middot; {variantSummary(o.items[0].variant_attributes)}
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
                    {readyToShip(o) ?? (action && !blockedByReturn ? (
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
                    ))}
                  </td>
                </tr>
                {isOpen && o.items.length > 1 && (
                  <tr className="bg-[var(--bg-page)]">
                    <td></td>
                    <td></td>
                    <td colSpan={6} className="px-4 py-3">
                      <table className="w-full text-[13px]">
                        <tbody className="divide-y divide-ink-100">
                          {o.items.map(line => (
                            <tr key={line.id}>
                              <td className="py-1.5 pr-3 text-ink-700">
                                {line.product_name}
                                {variantSummary(line.variant_attributes) && (
                                  <span className="text-ink-500">
                                    {" "}&middot; {variantSummary(line.variant_attributes)}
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

/**
 * Row/select-all checkbox for the label batch. Native input rather than a
 * styled div so keyboard and screen-reader behaviour comes free; the accent
 * colour is the one place outside a CTA where orange is correct, because the
 * checkbox IS the action.
 */
function SelectBox({
  checked,
  onChange,
  label,
  className = ""
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  className?: string;
}) {
  return (
    <input
      type="checkbox"
      checked={checked}
      onChange={onChange}
      aria-label={label}
      className={`w-4 h-4 rounded-xs border-ink-300 accent-[var(--tk-orange-500)] cursor-pointer align-middle ${className}`}
    />
  );
}
