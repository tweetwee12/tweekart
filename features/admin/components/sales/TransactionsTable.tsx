"use client";

import { useCallback, useState } from "react";
import { usePathname } from "next/navigation";
import type { Paged, TransactionRow } from "@/features/admin/server/sales";
import { PAGE_SIZE, salesHref, type SalesQuery } from "@/features/admin/sales-query";
import { fmtDateTime, money } from "./format";
import { SaleDrawer } from "./SaleDrawer";
import { ChannelBadge, EmptyState, MethodLabel, Pagination, SortTh, StatusBadge, TD, TDN, THEAD, Th } from "./ui";

/**
 * Orders in the period, one row each. Sorting and paging are links (the server
 * sorts and pages in Postgres); a row opens the sale in the drawer. The table
 * scrolls sideways on small screens rather than dropping money columns.
 */
export function TransactionsTable({ data, query }: { data: Paged<TransactionRow>; query: SalesQuery }) {
  const pathname = usePathname();
  const [open, setOpen] = useState<{ channel: "b2c" | "b2b"; id: string; order_no: string } | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const sortHref = (sort: string, dir: "asc" | "desc") => salesHref(query, { sort, dir: dir === "desc" ? undefined : "asc", page: undefined }, pathname);
  const pageHref = (page: number) => salesHref(query, { page: page > 1 ? String(page) : undefined }, pathname);
  const sortProps = { active: query.sort, dir: query.dir, hrefFor: sortHref };

  if (data.total === 0) return <EmptyState />;

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1680px] text-[13px]">
          <thead className={THEAD}>
            <tr>
              <SortTh label="Order ID" sortKey="order_no" align="left" {...sortProps} />
              <SortTh label="Date" sortKey="sold_at" align="left" {...sortProps} />
              <Th align="left">Customer</Th>
              <Th align="left">Type</Th>
              <Th align="left">Seller</Th>
              <Th align="left">Products</Th>
              <SortTh label="Qty" sortKey="qty" {...sortProps} />
              <SortTh label="Gross" sortKey="gross" {...sortProps} />
              <Th>Discount</Th>
              <Th>Shipping</Th>
              <Th>Tax</Th>
              <SortTh label="Net order value" sortKey="net" {...sortProps} />
              <SortTh label="Commission" sortKey="commission" {...sortProps} />
              <SortTh label="Seller earnings" sortKey="seller_earnings" {...sortProps} />
              <Th align="left">Payment</Th>
              <Th align="left">Payment status</Th>
              <Th align="left">Order status</Th>
              <SortTh label="Refund" sortKey="refund" {...sortProps} />
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {data.rows.map(r => (
              <tr
                key={`${r.channel}-${r.order_id}`}
                className="hover:bg-[var(--bg-page)] cursor-pointer"
                onClick={() => setOpen({ channel: r.channel, id: r.order_id, order_no: r.order_no })}
              >
                <td className={TD}>
                  <button
                    type="button"
                    className="font-bold text-navy-800 hover:underline whitespace-nowrap"
                    onClick={e => {
                      e.stopPropagation();
                      setOpen({ channel: r.channel, id: r.order_id, order_no: r.order_no });
                    }}
                  >
                    {r.order_no}
                  </button>
                </td>
                <td className={`${TD} whitespace-nowrap text-ink-700`}>{fmtDateTime(r.sold_at)}</td>
                <td className={TD}>
                  <div className="font-semibold text-ink-900 max-w-[180px] truncate">{r.customer_name ?? "—"}</div>
                  <div className="text-[11px] text-ink-500 max-w-[180px] truncate">{r.customer_email ?? ""}</div>
                </td>
                <td className={TD}>
                  <ChannelBadge channel={r.channel} />
                </td>
                <td className={TD}>
                  <span className="block max-w-[160px] truncate" title={r.sellers.join(", ")}>
                    {r.sellers[0] ?? "—"}
                    {r.sellers.length > 1 && <span className="text-ink-500"> +{r.sellers.length - 1}</span>}
                  </span>
                </td>
                <td className={TD}>
                  <span className="block max-w-[220px] truncate" title={r.products.join(", ")}>
                    {r.products[0]}
                    {r.products.length > 1 && <span className="text-ink-500"> +{r.products.length - 1} more</span>}
                  </span>
                </td>
                <td className={TDN}>{r.qty}</td>
                <td className={TDN}>{money(r.gross)}</td>
                <td className={TDN}>{r.discount ? `−${money(r.discount)}` : money(0)}</td>
                <td className={TDN}>{money(r.shipping)}</td>
                <td className={`${TDN} text-ink-500`}>{money(r.tax)}</td>
                <td className={`${TDN} font-bold text-ink-900`}>{money(r.net)}</td>
                <td className={TDN}>{money(r.commission)}</td>
                <td className={TDN}>{money(r.seller_earnings)}</td>
                <td className={TD}>
                  <MethodLabel method={r.payment_method} />
                </td>
                <td className={TD}>
                  <StatusBadge value={r.payment_status} />
                </td>
                <td className={TD}>
                  <StatusBadge value={r.order_status} />
                </td>
                <td className={`${TDN} ${r.refund ? "text-danger-700 font-semibold" : "text-ink-400"}`}>{r.refund ? `−${money(r.refund)}` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination page={query.page} total={data.total} pageSize={PAGE_SIZE} hrefFor={pageHref} />
      <p className="px-4 pb-3 text-[11px] text-ink-500">
        With a seller, category or brand filter the money columns show that slice of each order; shipping and tax are always the
        whole order&apos;s. Tax is the GST contained in GST-inclusive prices.
      </p>
      <SaleDrawer sale={open} onClose={close} />
    </>
  );
}
