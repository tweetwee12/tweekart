"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ExternalLink } from "lucide-react";
import type { CategoryNode, Paged, SellerSalesDetail, SellerSalesRow } from "@/features/admin/server/sales";
import { PAGE_SIZE, salesHref, type SalesQuery } from "@/features/admin/sales-query";
import { Drawer, DrawerState, useDrawerData } from "./Drawer";
import { SalesTrendChart } from "./SalesCharts";
import { bucketLabel, count, fmtDate, fmtDateTime, money } from "./format";
import { EmptyState, Figure, Pagination, SortTh, StatusBadge, TD, TDN, THEAD, Th } from "./ui";

export function SellerSalesTable({ data, query }: { data: Paged<SellerSalesRow>; query: SalesQuery }) {
  const pathname = usePathname();
  const [open, setOpen] = useState<{ id: string; name: string } | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const sortProps = {
    active: query.sort,
    dir: query.dir,
    hrefFor: (sort: string, dir: "asc" | "desc") => salesHref(query, { sort, dir: dir === "desc" ? undefined : "asc", page: undefined }, pathname)
  };
  if (data.total === 0) return <EmptyState />;

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1180px] text-[13px]">
          <thead className={THEAD}>
            <tr>
              <Th align="left">Seller</Th>
              <SortTh label="Orders" sortKey="orders" {...sortProps} />
              <SortTh label="Units sold" sortKey="units" {...sortProps} />
              <SortTh label="Gross sales" sortKey="gross" {...sortProps} />
              <Th>Discounts</Th>
              <SortTh label="Returns / refunds" sortKey="refunds" {...sortProps} />
              <SortTh label="Net sales" sortKey="net" {...sortProps} />
              <SortTh label="Commission" sortKey="commission" {...sortProps} />
              <SortTh label="Seller earnings" sortKey="seller_earnings" {...sortProps} />
              <SortTh label="Paid to seller" sortKey="paid" {...sortProps} />
              <SortTh label="Pending payout" sortKey="pending_payout" {...sortProps} />
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {data.rows.map(s => (
              <tr key={s.seller_id} className="hover:bg-[var(--bg-page)] cursor-pointer" onClick={() => setOpen({ id: s.seller_id, name: s.seller_name ?? "Seller" })}>
                <td className={TD}>
                  <button type="button" className="font-bold text-navy-800 hover:underline text-left">
                    {s.seller_name ?? "Unnamed seller"}
                  </button>
                </td>
                <td className={TDN}>{count(s.orders)}</td>
                <td className={TDN}>{count(s.units)}</td>
                <td className={TDN}>{money(s.gross)}</td>
                <td className={TDN}>{s.discount ? `−${money(s.discount)}` : money(0)}</td>
                <td className={`${TDN} ${s.refunds ? "text-danger-700" : ""}`}>{s.refunds ? `−${money(s.refunds)}` : money(0)}</td>
                <td className={`${TDN} font-bold text-ink-900`}>{money(s.net)}</td>
                <td className={TDN}>{money(s.commission)}</td>
                <td className={TDN}>{money(s.seller_earnings)}</td>
                <td className={TDN}>{money(s.paid)}</td>
                <td className={TDN}>{money(s.pending_payout)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination page={query.page} total={data.total} pageSize={PAGE_SIZE} hrefFor={p => salesHref(query, { page: p > 1 ? String(p) : undefined }, pathname)} />
      <p className="px-4 pb-3 text-[11px] text-ink-500">
        Paid to seller counts payouts sent inside this period. Pending payout is today&apos;s figure, whatever the range: what the
        ledger owes the seller now, plus live parcels not yet settled (in transit, or inside the return window) with no open return.
      </p>
      <SellerDrawer seller={open} query={query} onClose={close} />
    </>
  );
}

function SellerDrawer({ seller, query, onClose }: { seller: { id: string; name: string } | null; query: SalesQuery; onClose: () => void }) {
  const url = seller ? salesHref({ ...query, page: 1 }, { tab: undefined, sort: undefined, dir: undefined, page: undefined, seller: undefined }, `/api/admin/sales/sellers/${seller.id}`) : null;
  const { data: d, loading, error, retry } = useDrawerData<SellerSalesDetail>(url);
  return (
    <Drawer open={!!seller} onClose={onClose} title={seller?.name ?? "Seller"} subtitle="Sales analytics for the selected period" wide>
      <DrawerState loading={loading} error={error} what="seller" retry={retry} />
      {d && <SellerBody d={d} grain={query.grain} />}
    </Drawer>
  );
}

function Box({ title, children, subtitle }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-ink-200 rounded-xl p-4 min-w-0">
      <h3 className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-ink-500">{title}</h3>
      {subtitle && <p className="text-[12px] text-ink-500 mt-0.5">{subtitle}</p>}
      <div className="mt-2">{children}</div>
    </section>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white border border-ink-200 rounded-xl p-3">
      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 truncate">{label}</div>
      <div className="font-display font-extrabold text-lg text-navy-800 tabular-nums truncate">{value}</div>
    </div>
  );
}

function SellerBody({ d, grain }: { d: SellerSalesDetail; grain: SalesQuery["grain"] }) {
  const o = d.overview;
  const roots: CategoryNode[] = d.categories;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-600">
        {d.seller.code && <span className="font-mono font-bold text-ink-800">{d.seller.code}</span>}
        <span>{d.seller.has_pan ? "PAN on file" : "No PAN — TDS at the higher rate"}</span>
        <span>·</span>
        <span>{d.seller.has_gstin ? "GSTIN on file" : "No GSTIN"}</span>
        <Link href={`/admin/sellers/master-sheet/${d.seller.id}`} className="ml-auto inline-flex items-center gap-1 font-bold text-navy-800 hover:underline">
          View seller <ExternalLink size={12} strokeWidth={2} />
        </Link>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Mini label="Gross sales" value={money(o.gross)} />
        <Mini label="Net sales" value={money(o.net)} />
        <Mini label="Commission" value={money(o.commission)} />
        <Mini label="Seller earnings" value={money(o.seller_earnings)} />
        <Mini label="Orders" value={count(o.orders)} />
        <Mini label="Units sold" value={count(o.units)} />
        <Mini label="Refunds" value={money(o.refunds)} />
        <Mini label="Refunded units" value={count(o.refunded_units)} />
      </div>

      <Box title="Sales trend">
        <SalesTrendChart points={d.trend} grain={grain} />
      </Box>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Box title="Best-selling products">
          {d.topProducts.length === 0 ? (
            <p className="text-[13px] text-ink-500">No sales found for this period.</p>
          ) : (
            <ol className="divide-y divide-ink-100">
              {d.topProducts.map((p, i) => (
                <li key={p.product_id ?? p.product_name} className="py-1.5 flex items-center gap-2 text-[13px]">
                  <span className="w-5 text-ink-400 tabular-nums">{i + 1}</span>
                  <span className="flex-1 min-w-0 truncate font-semibold text-ink-900">{p.product_name}</span>
                  <span className="tabular-nums text-ink-600">{count(p.units)} sold</span>
                  <span className="tabular-nums font-semibold w-24 text-right">{money(p.gross)}</span>
                </li>
              ))}
            </ol>
          )}
        </Box>
        <Box title="Category performance">
          {roots.length === 0 ? (
            <p className="text-[13px] text-ink-500">No sales found for this period.</p>
          ) : (
            <ul className="divide-y divide-ink-100">
              {roots.map(c => (
                <li key={c.key} className="py-1.5 text-[13px]">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-ink-900 truncate">{c.label}</span>
                    <span className="tabular-nums font-semibold">{money(c.gross)}</span>
                  </div>
                  <div className="text-[12px] text-ink-500">
                    {count(c.units)} units · {count(c.orders)} orders · net {money(c.net)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Box>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Box title="Commission history" subtitle="By month, as booked on each order (net of refunds)">
          <table className="w-full text-[13px]">
            <thead className="text-[11px] uppercase tracking-wider text-ink-500">
              <tr>
                <th className="text-left py-1">Month</th>
                <th className="text-right py-1">Gross</th>
                <th className="text-right py-1">Commission</th>
                <th className="text-right py-1">Effective</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {d.monthly.filter(m => m.gross > 0).length === 0 && (
                <tr>
                  <td colSpan={4} className="py-3 text-ink-500">
                    No sales in the last twelve months.
                  </td>
                </tr>
              )}
              {d.monthly
                .filter(m => m.gross > 0)
                .reverse()
                .map(m => (
                  <tr key={m.bucket}>
                    <td className="py-1.5">{bucketLabel(m.bucket, "month")}</td>
                    <td className="py-1.5 text-right tabular-nums">{money(m.gross)}</td>
                    <td className="py-1.5 text-right tabular-nums">{money(m.commission)}</td>
                    <td className="py-1.5 text-right tabular-nums text-ink-500">{((m.commission / m.gross) * 100).toFixed(1)}%</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </Box>
        <Box title="Payout reconciliation" subtitle="The seller's ledger today">
          <Figure label="Seller earnings in this period" value={money(o.seller_earnings)} />
          <Figure label="Not yet settled (in transit)" value={money(d.wallet.pending)} muted />
          <Figure label="On hold (return window)" value={money(d.wallet.on_hold)} muted />
          <Figure label="Owed in the ledger" value={money(d.wallet.balance)} />
          <Figure label="Reserved for open payouts" value={money(d.wallet.reserved)} muted />
          <Figure label="Adjustments, all time" value={money(d.wallet.adjustments)} muted />
          <Figure label="Paid out, all time" value={money(d.wallet.paid)} strong />
          <div className="mt-3 text-[11px] font-extrabold uppercase tracking-[0.12em] text-ink-500">Recent payouts</div>
          {d.payouts.length === 0 ? (
            <p className="text-[13px] text-ink-500 py-1">No payouts yet.</p>
          ) : (
            <ul className="divide-y divide-ink-100">
              {d.payouts.map(p => (
                <li key={p.id} className="py-1.5 flex items-center gap-2 text-[13px]">
                  <span className="flex-1 text-ink-700">{fmtDate(p.paid_at ?? p.created_at)}</span>
                  {p.utr && <span className="font-mono text-[11px] text-ink-500">{p.utr}</span>}
                  <StatusBadge value={p.status === "paid" ? "paid" : "pending"} />
                  <span className="tabular-nums font-semibold w-24 text-right">{money(p.net)}</span>
                </li>
              ))}
            </ul>
          )}
        </Box>
      </div>

      <Box title="Refunds" subtitle="Orders in this period with money returned for this seller's goods">
        {d.refunds.length === 0 ? (
          <p className="text-[13px] text-ink-500">No refunds in this period.</p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {d.refunds.map(r => (
              <li key={r.order_id} className="py-1.5 flex items-center gap-2 text-[13px]">
                <span className="font-bold text-navy-800">{r.order_no}</span>
                <span className="text-ink-500">{fmtDateTime(r.sold_at)}</span>
                <span className="flex-1 min-w-0 truncate text-ink-700">{r.products.join(", ")}</span>
                <span className="tabular-nums font-semibold text-danger-700">−{money(r.refund)}</span>
              </li>
            ))}
          </ul>
        )}
      </Box>
    </>
  );
}
