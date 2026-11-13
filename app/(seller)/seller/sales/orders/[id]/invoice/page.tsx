import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireSeller } from "@/features/seller/auth";
import { getSellerInvoiceOrder } from "@/features/seller/salesMasterSheet";
import { documentSupplier, listOrderCreditNotes } from "@/features/orders/documents";
import {
  DocumentNumberLine,
  PlaceOfSupply,
  SupplierLines,
  TaxSummaryRows
} from "@/features/orders/components/GstDocumentParts";
import { documentDate, inr2, taxSummary } from "@/lib/gst-invoice";
import { stateCodeFromName } from "@/lib/gst-state-codes";
import { lineGstPct } from "@/lib/pricing";
import { COMPANY } from "@/lib/company";
import { rupees } from "@/lib/format";
import { PrintButton } from "./PrintButton";

export const dynamic = "force-dynamic";
// Personal/financial document — never index.
export const metadata: Metadata = { robots: { index: false, follow: false } };

const tnum = { fontVariantNumeric: "tabular-nums" as const };

/**
 * The seller's copy of their invoice for one order: the same document the
 * customer's invoice shows for this seller's part (number, supplier, place of
 * supply, GST heads — migration 106), plus what Tweekart keeps and pays out,
 * which is the seller's business only.
 */
export default async function SellerInvoicePage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ channel?: string }>;
}) {
  const auth = await requireSeller();
  if (!auth.ok) return null;

  const { id } = await params;
  const sp = await searchParams;
  const channel = sp.channel === "b2b" ? "b2b" : "b2c";

  const order = await getSellerInvoiceOrder(auth.userId, id, channel);
  if (!order) notFound();

  // A numbered invoice prints the supplier block frozen with its number (107);
  // one not yet accepted shows the seller as they are now.
  const [me, creditNotes] = await Promise.all([
    documentSupplier(auth.userId, order.supplier),
    channel === "b2c" ? listOrderCreditNotes(order.order_id, auth.userId) : Promise.resolve([])
  ]);
  const gstin = order.supplier ? me?.gstin ?? null : me?.gstin ?? order.seller_gstin ?? null;
  const composition = !!me?.composition;
  // A seller with no GSTIN, or a composition one, may not charge GST: their
  // sale is a BILL OF SUPPLY with no GST on it (migration 102). B2B is
  // untouched — there Tweekart is the supplier of record.
  const isB2B = order.channel === "b2b";
  const chargesGst = isB2B || (!!gstin && !composition);

  // Prices are GST-inclusive — the GST shown is the component already
  // contained in the goods, at each line's own rate (migration 103), after this
  // parcel's share of the coupon, exactly as the customer's invoice shows it.
  const a = order.shipping_address;
  const posCode = stateCodeFromName(a?.state ?? null);
  const discountFactor = order.subtotal > 0 ? Math.max(0, order.subtotal - order.discount) / order.subtotal : 1;
  // B2B: Tweekart supplies, so no seller state decides the heads — one figure.
  const summary = chargesGst
    ? taxSummary(order.items, discountFactor, isB2B ? null : me?.state_code ?? null, posCode)
    : null;
  const invoiceValue = order.subtotal - order.discount;
  const soldOn = new Date(order.sold_at).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata"
  });

  return (
    <main className="bg-[var(--bg-page)] min-h-screen">
      <div className="max-w-[800px] mx-auto px-4 md:px-6 py-6">
        <header className="flex items-center justify-between mb-5 print:hidden">
          <Link
            href="/seller/sales/master-sheet"
            className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink-600 hover:text-orange-600"
          >
            <ArrowLeft size={14} strokeWidth={2} /> Back to sales
          </Link>
          <PrintButton />
        </header>

        <article className="bg-white border border-ink-200 rounded-xl p-6 md:p-8 print:border-0 print:p-0">
          <div className="flex justify-between items-start gap-4 mb-8">
            <div>
              <div className="font-display font-extrabold text-2xl text-navy-800">
                <span className="text-orange-500">tweek</span>art
              </div>
              <p className="text-[12px] text-ink-500 mt-1">
                {COMPANY.legalName} · marketplace facilitator
              </p>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-ink-600">
                {chargesGst ? "Tax invoice" : "Bill of supply"}
              </div>
              {order.invoice_no ? (
                <>
                  <div className="font-mono text-sm mt-1">{order.invoice_no}</div>
                  <div className="text-[12px] text-ink-500 mt-0.5">
                    {order.invoice_date ? documentDate(order.invoice_date) : soldOn}
                  </div>
                </>
              ) : (
                <div className="text-[12px] text-ink-500 mt-1">{soldOn}</div>
              )}
              <div className="text-[12px] text-ink-500 mt-0.5">
                Order <span className="font-mono">{order.order_no}</span>
              </div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 mt-1">{order.channel.toUpperCase()}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-6 mb-8 text-sm">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600">Ship to</div>
              <div className="mt-1 leading-snug">
                <div className="font-bold">{order.customer_name ?? "—"}</div>
                {a && (
                  <div className="text-ink-700">
                    {a.line1}
                    {a.line2 ? `, ${a.line2}` : ""}
                    <br />
                    {a.city}, {a.state} {a.pincode}
                  </div>
                )}
                {order.buyer_gstin && (
                  <div className="text-ink-600">
                    {order.buyer_business_name && <div className="font-semibold text-ink-800">{order.buyer_business_name}</div>}
                    GSTIN <span className="font-mono">{order.buyer_gstin}</span>
                  </div>
                )}
                <div className="mt-1 text-[12px]">
                  <PlaceOfSupply stateCode={posCode} stateName={a?.state} />
                </div>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600">Sold by</div>
              <div className="mt-1 text-[13px] leading-snug">
                <SupplierLines
                  name={me?.name ?? "Seller"}
                  address={me?.address ?? null}
                  gstin={gstin}
                  enrolmentId={me?.enrolment_id ?? null}
                  composition={composition && !isB2B}
                />
                {!isB2B && (
                  <DocumentNumberLine
                    chargesGst={chargesGst}
                    number={order.invoice_no}
                    date={order.invoice_date}
                    cancelled={order.parcel_status === "cancelled"}
                  />
                )}
              </div>
            </div>
          </div>

          <table className="w-full text-sm border-t border-ink-200">
            <thead className="text-[12px] uppercase tracking-wider text-ink-600">
              <tr>
                <th className="text-left py-2 pr-3">Item</th>
                <th className="text-right py-2 px-3">Qty</th>
                <th className="text-right py-2 px-3">Unit price</th>
                <th className="text-right py-2 pl-3">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {order.items.map((it, i) => (
                <tr key={(it.product_id ?? "") + i}>
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold">{it.name}</div>
                    <div className="text-[12px] text-ink-500 capitalize">{it.condition}</div>
                    {(it.hsn_code || chargesGst) && (
                      <div className="text-[11px] text-ink-500 font-mono">
                        {[it.hsn_code ? `HSN ${it.hsn_code}` : null, chargesGst ? `GST ${lineGstPct(it.gst_rate_pct)}%` : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right" style={tnum}>{it.qty}</td>
                  <td className="py-2.5 px-3 text-right" style={tnum}>{rupees(it.unit_price)}</td>
                  <td className="py-2.5 pl-3 text-right font-bold" style={tnum}>{rupees(it.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <dl className="mt-4 ml-auto w-72 space-y-1 text-sm">
            <Row label="Subtotal" value={rupees(order.subtotal)} />
            {order.discount > 0 && <Row label="Coupon discount" value={`− ${rupees(order.discount)}`} />}
          </dl>
          <div className="ml-auto w-72 border-t border-ink-200 mt-2 pt-2 flex justify-between text-base">
            <span className="font-bold">Invoice value</span>
            <span className="font-display font-extrabold" style={tnum}>{rupees(invoiceValue)}</span>
          </div>

          {/* GST is included in the prices above (tax-inclusive pricing). */}
          {summary && (
            <div className="ml-auto w-72 mt-3 pt-3 border-t border-ink-100">
              <TaxSummaryRows summary={summary} />
            </div>
          )}

          {/* Not part of the invoice: what this sale earns the seller — the
              settlement the ledger posts (083), so every deduction is shown,
              not just the platform charge. B2B has no snapshot: the old figure. */}
          <div className="mt-6 ml-auto w-72 rounded-md bg-[var(--bg-page)] p-3 print:hidden">
            <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500 mb-1">Your earnings (not on the invoice)</div>
            {order.settlement ? (
              <dl className="space-y-1 text-[13px]">
                <Row label="Platform charge" value={`− ${inr2(order.settlement.commission)}`} />
                {order.settlement.platform_fee > 0 && <Row label="Platform fee" value={`− ${inr2(order.settlement.platform_fee)}`} />}
                {order.settlement.gst_on_fees > 0 && <Row label="GST on charges" value={`− ${inr2(order.settlement.gst_on_fees)}`} />}
                {order.settlement.shipping > 0 && <Row label="Delivery and return courier" value={`− ${inr2(order.settlement.shipping)}`} />}
                {order.settlement.tcs > 0 && <Row label="GST TCS" value={`− ${inr2(order.settlement.tcs)}`} />}
                {order.settlement.tds > 0 && <Row label="Income-tax TDS" value={`− ${inr2(order.settlement.tds)}`} />}
                <Row label="Net to you" value={inr2(order.settlement.settlement)} />
                <p className="pt-1 text-[11px] text-ink-500">
                  {order.settlement.posted_at
                    ? "Added to your balance."
                    : "Added to your balance after delivery and the return window, if nothing is returned."}
                </p>
              </dl>
            ) : (
              <dl className="space-y-1 text-[13px]">
                <Row label="Platform charge" value={`− ${rupees(order.platform_charge)}`} />
                <Row label="Net to you" value={rupees(order.net_to_seller)} />
              </dl>
            )}
          </div>

          {creditNotes.length > 0 && (
            <div className="mt-6 text-[12px] print:hidden">
              <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600">Credit notes</div>
              <ul className="mt-1 space-y-0.5">
                {creditNotes.map(cn => (
                  <li key={cn.id}>
                    <Link
                      href={`/seller/sales/credit-notes/${cn.id}`}
                      className="font-mono font-semibold text-ink-700 underline underline-offset-2 hover:text-orange-600"
                    >
                      {cn.credit_note_no}
                    </Link>
                    <span className="text-ink-500">
                      {" "}· {documentDate(cn.credit_note_date)} · {rupees(cn.amount)} for returned items
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="text-[11px] text-ink-500 mt-8 print:mt-12">
            {chargesGst
              ? "Prices are inclusive of GST."
              : "No GST is charged: you are not registered under GST, or you are a composition taxpayer."}{" "}
            This is a system-generated document covering only your line items on this order and needs no signature.
            For queries email {COMPANY.supportEmail} citing order {order.order_no}.
          </p>
        </article>
      </div>
    </main>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-ink-600">{label}</dt>
      <dd className="font-semibold" style={tnum}>
        {value}
      </dd>
    </div>
  );
}
