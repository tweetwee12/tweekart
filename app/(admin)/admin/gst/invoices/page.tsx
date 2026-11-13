import Link from "next/link";
import { Download } from "lucide-react";
import { requireAdmin } from "@/features/admin/auth";
import { getInvoiceRegister } from "@/features/admin/server/invoiceRegister";
import { PageHeader } from "@/components/panel/PageHeader";
import { Card, Chip, GstTabs, NotSetUp, fmtDay, inr } from "@/features/admin/components/gst/GstUi";
import { REGISTER_KINDS, filterRegister, parseRegisterQuery, registerQueryString } from "@/lib/gst/invoice-register";
import { monthRange } from "@/lib/gst-statement";
import { posLabel } from "@/lib/gst-state-codes";

export const dynamic = "force-dynamic";

const ROW_LIMIT = 500;

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

/**
 * Every seller's invoices and credit notes for a month, in one place: search
 * by number, order, buyer GSTIN or seller; open any document; see which GSTR-1
 * table each one goes in; and catch a gap in a seller's numbering.
 *
 * A plain GET form drives the filters, so the page stays a server component
 * and the CSV link carries exactly the same query.
 */
export default async function InvoiceRegisterPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return null;

  const q = parseRegisterQuery(await searchParams);
  const register = await getInvoiceRegister(q.month);
  const rows = filterRegister(register.rows, q);
  const label = monthRange(q.month)?.label ?? q.month;
  const qs = registerQueryString(q);

  const invoices = rows.filter(r => r.kind === "invoice" && !r.cancelled);
  const notes = rows.filter(r => r.kind === "credit_note");
  const sum = (list: typeof rows, f: (r: (typeof rows)[number]) => number) => list.reduce((t, r) => t + f(r), 0);
  const gst = (r: (typeof rows)[number]) => r.cgst + r.sgst + r.igst;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="GST"
        title="Invoice register"
        description="Every seller's invoices and credit notes for a month — search them, open any one, and see which GSTR-1 table each goes in."
        actions={
          register.available ? (
            <a
              href={`/api/admin/gst/invoices/export?${qs}`}
              className="h-10 px-4 inline-flex items-center rounded-md border border-ink-300 text-sm font-bold hover:bg-ink-100"
            >
              <Download size={15} strokeWidth={2} className="mr-1.5" />
              CSV
            </a>
          ) : null
        }
      />
      <GstTabs current="/admin/gst/invoices" />

      {!register.available ? (
        <NotSetUp migration="106" />
      ) : (
        <>
          <form method="get" className="bg-white border border-ink-200 rounded-xl p-4 grid grid-cols-2 md:grid-cols-8 gap-3 items-end">
            <div className="col-span-2 md:col-span-2 flex items-center gap-1.5">
              <Link
                href={`/admin/gst/invoices?${registerQueryString({ ...q, month: shiftMonth(q.month, -1) })}`}
                className="h-10 px-3 inline-flex items-center rounded-md border border-ink-200 text-[13px] font-bold hover:bg-ink-100"
                aria-label="Previous month"
              >
                ←
              </Link>
              <span className="h-10 px-3 inline-flex items-center rounded-md bg-ink-100 text-[13px] font-bold whitespace-nowrap flex-1 justify-center">{label}</span>
              <Link
                href={`/admin/gst/invoices?${registerQueryString({ ...q, month: shiftMonth(q.month, 1) })}`}
                className="h-10 px-3 inline-flex items-center rounded-md border border-ink-200 text-[13px] font-bold hover:bg-ink-100"
                aria-label="Next month"
              >
                →
              </Link>
              <input type="hidden" name="month" value={q.month} />
            </div>
            <label className="col-span-1 md:col-span-1 text-[11px] font-bold uppercase tracking-wider text-ink-600">
              Show
              <select name="kind" defaultValue={q.kind} className="mt-1 h-10 w-full rounded-md border border-ink-300 px-2 text-sm normal-case font-normal tracking-normal text-ink-900">
                {Object.entries(REGISTER_KINDS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="col-span-1 md:col-span-2 text-[11px] font-bold uppercase tracking-wider text-ink-600">
              Seller
              <select name="seller" defaultValue={q.seller ?? ""} className="mt-1 h-10 w-full rounded-md border border-ink-300 px-2 text-sm normal-case font-normal tracking-normal text-ink-900">
                <option value="">All sellers</option>
                {register.sellers.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="col-span-2 md:col-span-2 text-[11px] font-bold uppercase tracking-wider text-ink-600">
              Search
              <input
                type="search"
                name="q"
                defaultValue={q.q}
                placeholder="Number, order, buyer GSTIN, seller"
                className="mt-1 h-10 w-full rounded-md border border-ink-300 px-3 text-sm normal-case font-normal tracking-normal text-ink-900"
              />
            </label>
            <button type="submit" className="col-span-2 md:col-span-1 h-10 px-4 rounded-md bg-orange-500 text-white text-sm font-bold hover:bg-orange-600">
              Apply
            </button>
          </form>

          <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              ["Invoices", String(invoices.length)],
              ["Cancelled", String(rows.filter(r => r.kind === "invoice" && r.cancelled).length)],
              ["Credit notes", String(notes.length)],
              ["Taxable (invoices)", inr(sum(invoices, r => r.taxable))],
              ["GST (invoices)", inr(sum(invoices, gst))]
            ].map(([l, v]) => (
              <div key={l} className="bg-white border border-ink-200 rounded-xl p-4">
                <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500">{l}</div>
                <div className="font-display font-extrabold text-xl text-navy-800 tabular-nums mt-0.5">{v}</div>
              </div>
            ))}
          </section>

          {register.gaps.length > 0 && (
            <Card
              title="Gaps in numbering"
              description="Invoice and credit-note numbers must run without gaps (rule 46(b)). These numbers are missing between the first and last of the month — a document may be missing, or a number was skipped. Earlier months are not checked here."
            >
              <ul className="space-y-1.5 text-[13px]">
                {register.gaps.map(g => (
                  <li key={`${g.seller_id}-${g.series}`} className="flex flex-wrap gap-x-2">
                    <span className="font-semibold text-ink-900">{g.seller_name}</span>
                    <span className="font-mono text-ink-700">
                      {g.series}
                      {g.from}…{g.to}
                    </span>
                    <span className="text-danger-700 font-semibold">
                      missing {g.missing.join(", ")}
                      {g.missing_count ? ` and ${g.missing_count - g.missing.length} more` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card
            title={`Documents · ${label}`}
            description={rows.length > ROW_LIMIT ? `Showing the latest ${ROW_LIMIT} of ${rows.length}. The CSV has all of them.` : undefined}
          >
            {rows.length === 0 ? (
              <p className="text-[13px] text-ink-600">No invoices or credit notes in {label} match these filters.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                      <th className="py-2 pr-3">Number</th>
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Seller</th>
                      <th className="py-2 pr-3">Order</th>
                      <th className="py-2 pr-3">POS</th>
                      <th className="py-2 pr-3">GSTR-1</th>
                      <th className="py-2 pr-3 text-right">Taxable</th>
                      <th className="py-2 pr-3 text-right">GST</th>
                      <th className="py-2 pr-3 text-right">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, ROW_LIMIT).map(r => {
                      const href =
                        r.kind === "credit_note" && r.id && r.order_id
                          ? `/orders/${r.order_id}/credit-notes/${r.id}`
                          : r.order_id
                            ? `/orders/${r.order_id}/invoice`
                            : null;
                      return (
                        <tr key={`${r.kind}-${r.seller_id}-${r.number}`} className="border-b border-ink-100 align-top">
                          <td className="py-2 pr-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              {href ? (
                                <Link href={href} className="font-mono text-[12px] hover:text-orange-600">
                                  {r.number}
                                </Link>
                              ) : (
                                <span className="font-mono text-[12px]">{r.number}</span>
                              )}
                              {r.kind === "credit_note" && <Chip tone="info">Credit note</Chip>}
                              {r.cancelled && <Chip tone="danger">Cancelled</Chip>}
                            </div>
                            {r.against && <div className="text-[11px] text-ink-500 font-mono">against {r.against}</div>}
                            {r.buyer_gstin && <div className="text-[11px] text-ink-500 font-mono">buyer {r.buyer_gstin}</div>}
                          </td>
                          <td className="py-2 pr-3 whitespace-nowrap">{fmtDay(r.date)}</td>
                          <td className="py-2 pr-3">
                            <div>{r.seller_name}</div>
                            <div className="text-[11px] text-ink-500 font-mono">{r.seller_gstin ?? "No GSTIN"}</div>
                          </td>
                          <td className="py-2 pr-3 font-mono text-[12px] whitespace-nowrap">
                            {r.order_id ? (
                              <Link href={`/admin/orders/${r.order_id}`} className="hover:text-orange-600">
                                {r.order_no}
                              </Link>
                            ) : (
                              r.order_no
                            )}
                          </td>
                          <td className="py-2 pr-3 whitespace-nowrap">{r.pos_code ? posLabel(r.pos_code) : <span className="text-danger-700">Unknown</span>}</td>
                          <td className="py-2 pr-3 whitespace-nowrap text-ink-600">{r.gstr1_table}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{inr(r.taxable)}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{inr(gst(r))}</td>
                          <td className="py-2 pr-3 text-right tabular-nums font-semibold">{inr(r.value)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
