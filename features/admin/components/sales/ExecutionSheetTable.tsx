import Link from "next/link";
import type { ExecutionRow, TaxSplit } from "@/features/admin/server/sales-execution";
import { PAGE_SIZE, salesHref, type SalesQuery } from "@/features/admin/sales-query";
import { fmtDate, money } from "./format";
import { ChannelBadge, EmptyState, Pagination } from "./ui";

// The owner's "Sales Execution Sheet", column for column (A–X), plus Notes.
// One row per seller per order. Server component: paging is links.

type Totals = {
  amount: number; product_taxable: number; product_discount: number; p_igst: number; p_cgst: number; p_sgst: number;
  delivery_charge: number; delivery_discount: number; d_igst: number; d_cgst: number; d_sgst: number; unsplit: number;
};

const TH = "px-3 py-2 text-left whitespace-nowrap";
const THN = "px-3 py-2 text-right whitespace-nowrap";
const TD = "px-3 py-2 align-top";
const TDN = "px-3 py-2 align-top text-right tabular-nums whitespace-nowrap";

/** A tax head: blank where it does not apply (as in the sheet), flagged where the split is unknown. */
function Head({ v }: { v: number | null }) {
  if (v === null) return <span className="text-warning-700 text-[11px] font-bold">Not split</span>;
  if (v === 0) return <span className="text-ink-300">–</span>;
  return <>{money(v)}</>;
}

function Addr({ v }: { v: string | null }) {
  return <span className="block max-w-[220px] text-[12px] leading-snug text-ink-700">{v ?? "—"}</span>;
}

function heads(s: TaxSplit) {
  return [s.igst, s.cgst, s.sgst] as const;
}

export function ExecutionSheetTable({
  rows,
  total,
  totals,
  query
}: {
  rows: ExecutionRow[];
  total: number;
  totals: Totals;
  query: SalesQuery;
}) {
  if (total === 0) return <EmptyState />;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[2900px] text-[13px]">
          <thead className="bg-ink-100 text-[11px] uppercase tracking-wider text-ink-600">
            <tr className="border-b border-ink-200">
              <th colSpan={11} className="px-3 py-1.5 text-left">Order, seller and buyer</th>
              <th className="px-3 py-1.5" />
              <th colSpan={5} className="px-3 py-1.5 text-center bg-[var(--tk-info-50)] text-[var(--tk-info-700)]">Product</th>
              <th colSpan={5} className="px-3 py-1.5 text-center bg-b2b-50 text-b2b-500">Delivery</th>
              <th colSpan={3} className="px-3 py-1.5" />
            </tr>
            <tr>
              <th className={TH}>Order date</th>
              <th className={TH}>Seller ID</th>
              <th className={TH}>Seller GST</th>
              <th className={TH}>Seller name</th>
              <th className={TH}>Seller address</th>
              <th className={TH}>Pickup godown address</th>
              <th className={TH}>Buyer ID</th>
              <th className={TH}>Buyer name</th>
              <th className={TH}>Buyer&apos;s GST</th>
              <th className={TH}>Buyer&apos;s address</th>
              <th className={TH}>Buyer delivery address</th>
              <th className={THN}>Amount</th>
              <th className={THN}>Product taxable amount</th>
              <th className={THN}>Discount</th>
              <th className={THN}>IGST</th>
              <th className={THN}>CGST</th>
              <th className={THN}>SGST</th>
              <th className={THN}>Delivery charge</th>
              <th className={THN}>Discount</th>
              <th className={THN}>IGST</th>
              <th className={THN}>CGST</th>
              <th className={THN}>SGST</th>
              <th className={TH}>Delivery date</th>
              <th className={TH}>Payment mode</th>
              <th className={TH}>Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {rows.map(r => (
              <tr key={`${r.order_id}:${r.seller_id ?? "none"}`} className="hover:bg-[var(--bg-page)]">
                <td className={TD}>
                  <div className="whitespace-nowrap">{fmtDate(r.order_date)}</div>
                  <Link href={`/admin/orders/${r.order_id}${r.channel === "b2b" ? "?type=b2b" : ""}`} className="text-[11px] font-bold text-navy-800 hover:underline whitespace-nowrap">
                    {r.order_no}
                  </Link>{" "}
                  <ChannelBadge channel={r.channel} />
                </td>
                <td className={`${TD} font-mono text-[12px] whitespace-nowrap`}>
                  {r.seller_id ? (
                    <Link href={`/admin/sellers/master-sheet/${r.seller_id}`} className="hover:underline">
                      {r.seller_code ?? r.seller_id.slice(0, 8)}
                    </Link>
                  ) : (
                    "—"
                  )}
                </td>
                <td className={`${TD} font-mono text-[12px] whitespace-nowrap`}>{r.seller_gstin ?? <span className="text-ink-400">None</span>}</td>
                <td className={`${TD} font-semibold text-ink-900 whitespace-nowrap`}>{r.seller_name ?? "—"}</td>
                <td className={TD}><Addr v={r.seller_address} /></td>
                <td className={TD}><Addr v={r.pickup_address} /></td>
                <td className={`${TD} font-mono text-[11px] text-ink-500 whitespace-nowrap`} title={r.buyer_id}>{r.buyer_id.slice(0, 8)}</td>
                <td className={`${TD} whitespace-nowrap`}>{r.buyer_name ?? "—"}</td>
                <td className={`${TD} font-mono text-[12px] whitespace-nowrap`}>{r.buyer_gstin ?? <span className="text-ink-400">Unregistered</span>}</td>
                <td className={TD}><Addr v={r.buyer_address} /></td>
                <td className={TD}><Addr v={r.delivery_address} /></td>
                <td className={`${TDN} font-bold text-ink-900`}>{money(r.amount)}</td>
                <td className={TDN}>{money(r.product_taxable)}</td>
                <td className={TDN}>{r.product_discount ? money(r.product_discount) : <span className="text-ink-300">–</span>}</td>
                {heads(r.product).map((v, i) => (
                  <td key={`p${i}`} className={TDN}><Head v={v} /></td>
                ))}
                <td className={TDN}>{money(r.delivery_charge)}</td>
                <td className={TDN}>{r.delivery_discount ? money(r.delivery_discount) : <span className="text-ink-300">–</span>}</td>
                {heads(r.delivery).map((v, i) => (
                  <td key={`d${i}`} className={TDN}><Head v={v} /></td>
                ))}
                <td className={`${TD} whitespace-nowrap`}>{r.delivered_at ? fmtDate(r.delivered_at) : <span className="text-ink-400">Not delivered</span>}</td>
                <td className={`${TD} whitespace-nowrap`}>{r.payment_mode}</td>
                <td className={TD}>
                  <div className="max-w-[280px] text-[11px] leading-snug">
                    <div className="text-ink-600">
                      {r.supply === "intra" && `Intra-state (${r.supplier_state}) · CGST + SGST · ${r.rate_pct}%`}
                      {r.supply === "inter" && `Inter-state (${r.supplier_state} → ${r.pos_state}) · IGST · ${r.rate_pct}%`}
                    </div>
                    {r.notes.map(n => (
                      <div key={n} className="text-warning-700">{n}</div>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-ink-50 border-t-2 border-ink-200 font-bold text-ink-900">
            <tr>
              <td colSpan={11} className="px-3 py-2.5 text-[12px] uppercase tracking-wider text-ink-600">
                Total · {total.toLocaleString("en-IN")} row{total === 1 ? "" : "s"} in this period
              </td>
              <td className={TDN}>{money(totals.amount)}</td>
              <td className={TDN}>{money(totals.product_taxable)}</td>
              <td className={TDN}>{money(totals.product_discount)}</td>
              <td className={TDN}>{money(totals.p_igst)}</td>
              <td className={TDN}>{money(totals.p_cgst)}</td>
              <td className={TDN}>{money(totals.p_sgst)}</td>
              <td className={TDN}>{money(totals.delivery_charge)}</td>
              <td className={TDN}>{money(totals.delivery_discount)}</td>
              <td className={TDN}>{money(totals.d_igst)}</td>
              <td className={TDN}>{money(totals.d_cgst)}</td>
              <td className={TDN}>{money(totals.d_sgst)}</td>
              <td colSpan={3} className="px-3 py-2.5 text-[12px] text-warning-700">
                {totals.unsplit > 0 && `${money(totals.unsplit)} GST not split — see Notes`}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <Pagination page={query.page} total={total} pageSize={PAGE_SIZE} hrefFor={pg => salesHref(query, { page: pg > 1 ? String(pg) : undefined })} />
    </>
  );
}
