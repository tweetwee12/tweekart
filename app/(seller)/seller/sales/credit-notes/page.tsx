import Link from "next/link";
import type { Metadata } from "next";
import { requireSeller } from "@/features/seller/auth";
import { listSellerCreditNotes } from "@/features/orders/documents";
import { PageHeader } from "@/components/panel/PageHeader";
import { documentDate, inr2 } from "@/lib/gst-invoice";

export const dynamic = "force-dynamic";
// Financial documents — never index.
export const metadata: Metadata = { robots: { index: false, follow: false } };

const LIMIT = 200;

/**
 * Every credit note the seller has issued (migration 106 issues one per return
 * and seller when the refund is made), newest first, each opening the note and
 * the invoice it adjusts. Scoped to the signed-in seller only.
 */
export default async function SellerCreditNotesPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  const notes = await listSellerCreditNotes(auth.userId, LIMIT);
  const tnum = { fontVariantNumeric: "tabular-nums" as const };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Finance"
        title="Credit notes"
        description="Issued in your name when a return is refunded. Each one reduces the invoice it names — report them in your GSTR-1 for the month of the note's date."
      />

      {notes.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">No credit notes yet.</div>
      ) : (
        <section className="bg-white border border-ink-200 rounded-xl p-5">
          {notes.length >= LIMIT && (
            <p className="text-[12px] text-ink-500 mb-3">
              The latest {LIMIT}. Older ones are in your <Link href="/seller/gst" className="font-semibold text-orange-600 hover:text-orange-700">GST statement</Link> for their month.
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-[13px]">
              <thead className="text-[11px] uppercase tracking-wider text-ink-500">
                <tr>
                  <th className="py-2 px-2 text-left">Number</th>
                  <th className="py-2 px-2 text-left">Date</th>
                  <th className="py-2 px-2 text-left">Against invoice</th>
                  <th className="py-2 px-2 text-left">Order</th>
                  <th className="py-2 px-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {notes.map(n => (
                  <tr key={n.id}>
                    <td className="py-2 px-2 font-mono">
                      <Link href={`/seller/sales/credit-notes/${n.id}`} className="text-ink-800 hover:text-orange-600">
                        {n.credit_note_no}
                      </Link>
                    </td>
                    <td className="py-2 px-2 whitespace-nowrap text-ink-700">{documentDate(n.credit_note_date)}</td>
                    <td className="py-2 px-2 font-mono text-ink-700">
                      {n.invoice_no ? (
                        <Link href={`/seller/sales/orders/${n.order_id}/invoice`} className="hover:text-orange-600">
                          {n.invoice_no}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-2 px-2 font-mono text-ink-700">{n.order_no ?? "—"}</td>
                    <td className="py-2 px-2 text-right text-ink-800 font-semibold" style={tnum}>
                      {inr2(n.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
