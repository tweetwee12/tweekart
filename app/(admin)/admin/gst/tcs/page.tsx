import Link from "next/link";
import { Download } from "lucide-react";
import { requireAdmin } from "@/features/admin/auth";
import { getTcsLedger } from "@/features/admin/server/tcsLedger";
import { parseTcsQuery, tcsQueryString } from "@/features/admin/tcs-query";
import { PageHeader } from "@/components/panel/PageHeader";
import { Card, Chip, GstTabs, fmtDay, fmtIst, inr } from "@/features/admin/components/gst/GstUi";
import { GST_STATES } from "@/lib/gst-state-codes";
import { addMonths, periodLabel } from "@/lib/gst/compliance";

export const dynamic = "force-dynamic";

const ROW_LIMIT = 500;

/**
 * The TCS ledger: every parcel's TCS for a month, filterable by seller and
 * place of supply, with state-wise and seller-wise totals, returns raised in
 * the month, and sellers whose returns outrun their supplies.
 *
 * A plain GET form drives the filters, so the page stays a server component
 * and the CSV link carries exactly the same query.
 */
export default async function TcsLedgerPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return null;

  const q = parseTcsQuery(await searchParams);
  const ledger = await getTcsLedger({ period: q.period, scope: q.scope, sellerId: q.seller, pos: q.pos });
  const qs = tcsQueryString(q);
  const prev = addMonths(q.period, -1);
  const next = addMonths(q.period, 1);
  const lateReturns = ledger.returns.filter(r => r.after_delivery_month);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="GST"
        title="TCS ledger"
        description="TCS stamped on every parcel and withheld from the seller's settlement, by month, seller and place of supply."
        actions={
          <a
            href={`/api/admin/gst/tcs/export?${qs}`}
            className="h-10 px-4 inline-flex items-center rounded-md border border-ink-300 text-sm font-bold hover:bg-ink-100"
          >
            <Download size={15} strokeWidth={2} className="mr-1.5" />
            CSV
          </a>
        }
      />
      <GstTabs current="/admin/gst/tcs" />

      <form method="get" className="bg-white border border-ink-200 rounded-xl p-4 grid grid-cols-2 md:grid-cols-7 gap-3 items-end">
        <div className="col-span-2 md:col-span-2 flex items-center gap-1.5">
          <Link href={`/admin/gst/tcs?${tcsQueryString({ ...q, period: prev })}`} className="h-10 px-3 inline-flex items-center rounded-md border border-ink-200 text-[13px] font-bold hover:bg-ink-100" aria-label="Previous month">←</Link>
          <span className="h-10 px-3 inline-flex items-center rounded-md bg-ink-100 text-[13px] font-bold whitespace-nowrap flex-1 justify-center">{periodLabel(q.period)}</span>
          <Link href={`/admin/gst/tcs?${tcsQueryString({ ...q, period: next })}`} className="h-10 px-3 inline-flex items-center rounded-md border border-ink-200 text-[13px] font-bold hover:bg-ink-100" aria-label="Next month">→</Link>
          <input type="hidden" name="y" value={q.period.year} />
          <input type="hidden" name="m" value={q.period.month} />
        </div>
        <label className="col-span-1 md:col-span-1 text-[11px] font-bold uppercase tracking-wider text-ink-600">
          Count by
          <select name="scope" defaultValue={q.scope} className="mt-1 h-10 w-full rounded-md border border-ink-300 px-2 text-sm normal-case font-normal tracking-normal text-ink-900">
            <option value="delivered">Delivered in month</option>
            <option value="placed">Ordered in month</option>
          </select>
        </label>
        <label className="col-span-1 md:col-span-2 text-[11px] font-bold uppercase tracking-wider text-ink-600">
          Seller
          <select name="seller" defaultValue={q.seller ?? ""} className="mt-1 h-10 w-full rounded-md border border-ink-300 px-2 text-sm normal-case font-normal tracking-normal text-ink-900">
            <option value="">All sellers</option>
            {ledger.sellers.map(s => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className="col-span-1 md:col-span-1 text-[11px] font-bold uppercase tracking-wider text-ink-600">
          Place of supply
          <select name="pos" defaultValue={q.pos ?? ""} className="mt-1 h-10 w-full rounded-md border border-ink-300 px-2 text-sm normal-case font-normal tracking-normal text-ink-900">
            <option value="">All states</option>
            {GST_STATES.map(s => (
              <option key={s.code} value={s.code}>{s.code} · {s.name}</option>
            ))}
            <option value="unmapped">Unmapped</option>
          </select>
        </label>
        <button type="submit" className="col-span-1 h-10 px-4 rounded-md bg-orange-500 text-white text-sm font-bold hover:bg-orange-600">
          Apply
        </button>
      </form>

      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          ["Parcels", String(ledger.totals.parcels)],
          ["Taxable value", inr(ledger.totals.taxable)],
          ["Returns (taxable)", inr(ledger.totals.returns)],
          ["TCS withheld", inr(ledger.totals.tcs)],
          ["TCS not yet posted", inr(ledger.totals.unposted_tcs)]
        ].map(([l, v]) => (
          <div key={l} className="bg-white border border-ink-200 rounded-xl p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500">{l}</div>
            <div className="font-display font-extrabold text-xl text-navy-800 tabular-nums mt-0.5">{v}</div>
          </div>
        ))}
      </section>
      <p className="text-[12px] text-ink-500 -mt-2">
        &ldquo;Not yet posted&rdquo; is TCS on parcels whose settlement has not reached the seller ledger yet (it posts
        after delivery and the hold period with no open return). Sellers with no GSTIN carry 0% TCS.
      </p>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <Card title="By place of supply">
          <GroupTable rows={ledger.byState} first="State" />
        </Card>
        <Card title="By seller">
          <GroupTable rows={ledger.bySeller} first="Seller" />
        </Card>
      </div>

      <Card
        title="Returns this month"
        description={
          <>
            The returns this month&apos;s GSTR-8 subtracts: every credit note dated in the month (issued when the refund
            is made), whichever month the goods were delivered in. Returns still being processed count in the month they
            are refunded.
          </>
        }
      >
        {ledger.returns.length === 0 ? (
          <p className="text-[13px] text-ink-600">No returns refunded in {periodLabel(q.period)}.</p>
        ) : (
          <>
            {lateReturns.length > 0 && (
              <p className="mb-3 text-[13px] text-ink-600">
                {lateReturns.length} return{lateReturns.length === 1 ? "" : "s"} ({inr(lateReturns.reduce((t, r) => t + r.taxable, 0))} taxable) are of goods
                delivered in an earlier month. They reduce this month&apos;s GSTR-8, not the month of delivery.
              </p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                    <th className="py-2 pr-3">Order</th>
                    <th className="py-2 pr-3">Seller</th>
                    <th className="py-2 pr-3">Counts on</th>
                    <th className="py-2 pr-3">Delivered</th>
                    <th className="py-2 pr-3">Credit note</th>
                    <th className="py-2 pr-3 text-right">Amount</th>
                    <th className="py-2 pr-3 text-right">Taxable</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.returns.map((r, i) => (
                    <tr key={`${r.return_id}-${i}`} className="border-b border-ink-100">
                      <td className="py-2 pr-3 font-mono">
                        <Link href={`/admin/orders/${r.order_id}`} className="hover:text-orange-600">{r.order_no}</Link>
                      </td>
                      <td className="py-2 pr-3">{r.business_name}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">{fmtDay(r.counted_on)}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        {fmtIst(r.delivered_at)} {r.after_delivery_month && <Chip tone="neutral">Earlier month</Chip>}
                      </td>
                      <td className="py-2 pr-3 font-mono text-[12px]">{r.credit_note_no ?? "Refund (before credit notes)"}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{inr(r.amount)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{inr(r.taxable)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      {q.scope === "delivered" && (
        <Card
          title="Sellers with more returns than supplies this month"
          description="Supplies delivered this month against returns this month, as GSTR-8 counts them. A seller below zero is filed with a negative net and no TCS for the month."
        >
          {ledger.negativeSellers.length === 0 ? (
            <p className="text-[13px] text-ink-600">None this month.</p>
          ) : (
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                  <th className="py-2 pr-3">Seller</th>
                  <th className="py-2 pr-3 text-right">Supplies</th>
                  <th className="py-2 pr-3 text-right">Returns</th>
                  <th className="py-2 pr-3 text-right">Net</th>
                </tr>
              </thead>
              <tbody>
                {ledger.negativeSellers.map(s => (
                  <tr key={s.seller_id} className="border-b border-ink-100">
                    <td className="py-2 pr-3">{s.business_name}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{inr(s.supplies)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{inr(s.returns)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-danger-700 font-semibold">{inr(s.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      <Card title={`Parcels · ${periodLabel(q.period)}`} description={ledger.rows.length > ROW_LIMIT ? `Showing the latest ${ROW_LIMIT} of ${ledger.rows.length}. The CSV has all of them.` : undefined}>
        {ledger.rows.length === 0 ? (
          <p className="text-[13px] text-ink-600">
            No parcels {q.scope === "delivered" ? "delivered" : "ordered"} in {periodLabel(q.period)} match these filters.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                  <th className="py-2 pr-3">Order</th>
                  <th className="py-2 pr-3">Seller</th>
                  <th className="py-2 pr-3">GSTIN</th>
                  <th className="py-2 pr-3">POS</th>
                  <th className="py-2 pr-3">{q.scope === "delivered" ? "Delivered" : "Status"}</th>
                  <th className="py-2 pr-3 text-right">Taxable</th>
                  <th className="py-2 pr-3 text-right">Rate</th>
                  <th className="py-2 pr-3 text-right">TCS</th>
                  <th className="py-2 pr-3 text-right">Returns</th>
                  <th className="py-2 pr-3">Ledger</th>
                </tr>
              </thead>
              <tbody>
                {ledger.rows.slice(0, ROW_LIMIT).map(r => (
                  <tr key={`${r.order_id}-${r.seller_id}`} className="border-b border-ink-100">
                    <td className="py-2 pr-3 font-mono whitespace-nowrap">
                      <Link href={`/admin/orders/${r.order_id}`} className="hover:text-orange-600">{r.order_no}</Link>
                    </td>
                    <td className="py-2 pr-3">{r.business_name}</td>
                    <td className="py-2 pr-3 font-mono text-[12px]">{r.gstin ?? <Chip tone="neutral">No GSTIN</Chip>}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{r.pos_code ?? <span className="text-danger-700">Unmapped</span>}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{q.scope === "delivered" ? fmtIst(r.delivered_at) : <span className="capitalize">{r.status}</span>}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{inr(r.taxable)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{(r.rate * 100).toFixed(2)}%</td>
                    <td className="py-2 pr-3 text-right tabular-nums font-semibold">{inr(r.tcs)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-ink-500">{r.returns_taxable ? inr(r.returns_taxable) : "—"}</td>
                    <td className="py-2 pr-3">{r.posted_at ? <Chip tone="success">Posted</Chip> : <Chip tone="neutral">Held</Chip>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function GroupTable({ rows, first }: { rows: { key: string; label: string; parcels: number; taxable: number; returns: number; net: number; tcs: number }[]; first: string }) {
  if (rows.length === 0) return <p className="text-[13px] text-ink-600">Nothing for these filters.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
            <th className="py-2 pr-3">{first}</th>
            <th className="py-2 pr-3 text-right">Parcels</th>
            <th className="py-2 pr-3 text-right">Taxable</th>
            <th className="py-2 pr-3 text-right">Returns</th>
            <th className="py-2 pr-3 text-right">TCS</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(g => (
            <tr key={g.key} className="border-b border-ink-100">
              <td className="py-2 pr-3">{g.label}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{g.parcels}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{inr(g.taxable)}</td>
              <td className="py-2 pr-3 text-right tabular-nums text-ink-500">{g.returns ? inr(g.returns) : "—"}</td>
              <td className="py-2 pr-3 text-right tabular-nums font-semibold">{inr(g.tcs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
