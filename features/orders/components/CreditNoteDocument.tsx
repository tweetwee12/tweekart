import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { CreditNote, SellerIdentity } from "@/features/orders/documents";
import { PlaceOfSupply, SupplierLines, TaxSummaryRows } from "@/features/orders/components/GstDocumentParts";
import { PrintDocumentButton } from "@/features/orders/components/PrintDocumentButton";
import { documentDate, taxSummary } from "@/lib/gst-invoice";
import { stateCodeFromName } from "@/lib/gst-state-codes";
import { lineGstPct } from "@/lib/pricing";
import { COMPANY } from "@/lib/company";
import { rupees, variantSummary } from "@/lib/format";

const tnum = { fontVariantNumeric: "tabular-nums" as const };

type Address = { name?: string; line1?: string; line2?: string | null; city?: string; state?: string; pincode?: string } | null;

/**
 * A seller's credit note for a refunded return (migration 106, CGST Act s.34,
 * rule 53): its own number, the invoice it adjusts, the returned lines as they
 * were frozen when it was issued, and the GST that comes off — under the same
 * heads the invoice charged it.
 */
export function CreditNoteDocument({
  note,
  seller,
  orderNo,
  address,
  backHref
}: {
  note: CreditNote;
  seller: SellerIdentity | null;
  orderNo: string;
  address: Address;
  backHref: string;
}) {
  const chargesGst = !!seller?.charges_gst;
  const posCode = stateCodeFromName(address?.state ?? null);
  // Return amounts are what was refunded: the coupon is already out of them.
  const summary = chargesGst
    ? taxSummary(
        note.lines.map(l => ({ line_total: l.amount, gst_rate_pct: l.gst_rate_pct })),
        1,
        seller?.state_code ?? null,
        posCode
      )
    : null;

  return (
    // A div, not <main>: the seller panel shell already owns the landmark.
    <div className="bg-[var(--bg-page)] min-h-screen">
      <div className="max-w-[800px] mx-auto px-4 md:px-6 py-6">
        <header className="flex items-center justify-between mb-5 print:hidden">
          <Link
            href={backHref}
            className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink-600 hover:text-orange-600"
            prefetch={false}
          >
            <ArrowLeft size={14} strokeWidth={2} /> Back
          </Link>
          <PrintDocumentButton label="Download credit note" />
        </header>

        <article className="bg-white border border-ink-200 rounded-xl p-6 md:p-8 print:border-0 print:p-0">
          <div className="flex justify-between items-start gap-4 mb-8">
            <div>
              <div className="font-display font-extrabold text-2xl text-navy-800">
                <span className="text-orange-500">tweek</span>art
              </div>
              <p className="text-[12px] text-ink-500 mt-1">{COMPANY.legalName} · marketplace facilitator</p>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-ink-600">Credit note</div>
              <div className="font-mono text-sm mt-1">{note.credit_note_no}</div>
              <div className="text-[12px] text-ink-500 mt-0.5">{documentDate(note.credit_note_date)}</div>
              <div className="text-[12px] text-ink-500 mt-0.5">
                Against {chargesGst ? "invoice" : "bill of supply"}{" "}
                <span className="font-mono">{note.invoice_no ?? "—"}</span>
                {note.invoice_date ? ` of ${documentDate(note.invoice_date)}` : ""}
              </div>
              <div className="text-[12px] text-ink-500 mt-0.5">
                Order <span className="font-mono">{orderNo}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-6 mb-8 text-sm">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600">Customer</div>
              <div className="mt-1 leading-snug">
                <div className="font-bold">{address?.name ?? "—"}</div>
                {address && (
                  <div className="text-ink-700">
                    {address.line1}
                    {address.line2 ? `, ${address.line2}` : ""}
                    <br />
                    {address.city}, {address.state} {address.pincode}
                  </div>
                )}
                <div className="mt-1 text-[12px]">
                  <PlaceOfSupply stateCode={posCode} stateName={address?.state} />
                </div>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600">Issued by</div>
              <div className="mt-1 text-[13px] leading-snug">
                <SupplierLines
                  name={seller?.name ?? "Seller"}
                  address={seller?.address ?? null}
                  gstin={seller?.gstin ?? null}
                  enrolmentId={seller?.enrolment_id ?? null}
                  composition={!!seller?.composition}
                />
              </div>
            </div>
          </div>

          <table className="w-full text-sm border-t border-ink-200">
            <thead className="text-[12px] uppercase tracking-wider text-ink-600">
              <tr>
                <th className="text-left py-2 pr-3">Returned item</th>
                <th className="text-right py-2 px-3">Qty</th>
                <th className="text-right py-2 pl-3">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {note.lines.map(l => (
                <tr key={l.order_item_id}>
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold">{l.name}</div>
                    {variantSummary(l.variant_attributes) && (
                      <div className="text-[12px] font-semibold text-ink-700">{variantSummary(l.variant_attributes)}</div>
                    )}
                    {(l.hsn_code || chargesGst) && (
                      <div className="text-[11px] text-ink-500 font-mono">
                        {[l.hsn_code ? `HSN ${l.hsn_code}` : null, chargesGst ? `GST ${lineGstPct(l.gst_rate_pct)}%` : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right" style={tnum}>{l.qty}</td>
                  <td className="py-2.5 pl-3 text-right font-bold" style={tnum}>{rupees(l.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="ml-auto w-72 border-t border-ink-200 mt-2 pt-2 flex justify-between text-base">
            <span className="font-bold">Credit value</span>
            <span className="font-display font-extrabold" style={tnum}>{rupees(note.amount)}</span>
          </div>
          {summary && (
            <div className="ml-auto w-72 mt-3 pt-3 border-t border-ink-100">
              <TaxSummaryRows summary={summary} taxableLabel="Taxable value reduced" />
            </div>
          )}

          <p className="text-[11px] text-ink-500 mt-8 print:mt-12">
            Issued for goods returned on order {orderNo}.{" "}
            {chargesGst ? "Amounts include GST." : "No GST was charged on the original bill of supply."} This is a
            system-generated document and needs no signature. For queries email {COMPANY.supportEmail} citing{" "}
            {note.credit_note_no}.
          </p>
        </article>
      </div>
    </div>
  );
}
