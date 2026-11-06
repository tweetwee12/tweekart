import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireSeller } from "@/features/seller/auth";
import { getSellerInvoiceOrder } from "@/features/seller/salesMasterSheet";
import { getSellerSupplyScopes } from "@/features/seller/supply-scope";
import { getSellerGstStatus } from "@/features/seller/gst";
import { gstByRate, lineGstPct } from "@/lib/pricing";
import { COMPANY } from "@/lib/company";
import { rupees } from "@/lib/format";
import { PrintButton } from "./PrintButton";

export const dynamic = "force-dynamic";
// Personal/financial document — never index.
export const metadata: Metadata = { robots: { index: false, follow: false } };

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

  // A seller with no GSTIN, or a composition one, may not charge GST: their
  // sale is a BILL OF SUPPLY with no GST on it (migration 102). B2B is
  // untouched — there Tweekart is the supplier of record.
  const [scope, gstStatus] = await Promise.all([
    getSellerSupplyScopes([auth.userId]).then(m => m.get(auth.userId)),
    getSellerGstStatus(auth.userId)
  ]);
  const gstin = scope?.gstin ?? order.seller_gstin ?? null;
  const composition = !!scope?.composition;
  const chargesGst = order.channel === "b2b" || (!!gstin && !composition);

  // Prices are GST-inclusive — the GST shown is the component already
  // contained in the subtotal, at each line's own rate (migration 103), same
  // convention as the customer invoice. One row per rate.
  const gstRows = chargesGst ? gstByRate(order.items) : [];
  const tax = gstRows.reduce((s, r) => s + r.gst, 0);
  const taxableValue = order.subtotal - tax;
  const invoiceDate = new Date(order.sold_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  const a = order.shipping_address;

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
              <div className="font-mono text-sm mt-1">{order.order_no}</div>
              <div className="text-[12px] text-ink-500 mt-0.5">{invoiceDate}</div>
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
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600">Sold by</div>
              <div className="mt-1 text-ink-700">
                {gstin
                  ? `GSTIN ${gstin}`
                  : `Not registered under GST${gstStatus.enrolment_id ? ` · Enrolment no. ${gstStatus.enrolment_id}` : ""}`}
              </div>
              {composition && order.channel !== "b2b" && (
                // Rule 5(1)(g) of the CGST Rules: required on a composition
                // taxpayer's bill of supply.
                <div className="text-[12px] text-ink-500 mt-0.5">
                  Composition taxable person, not eligible to collect tax on supplies.
                </div>
              )}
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
                  <td className="py-2.5 px-3 text-right" style={{ fontVariantNumeric: "tabular-nums" }}>{it.qty}</td>
                  <td className="py-2.5 px-3 text-right" style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(it.unit_price)}</td>
                  <td className="py-2.5 pl-3 text-right font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(it.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="ml-auto w-72 border-t border-ink-200 mt-2 pt-2 flex justify-between text-base">
            <span className="font-bold">Subtotal</span>
            <span className="font-display font-extrabold" style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(order.subtotal)}</span>
          </div>
          <dl className="ml-auto w-72 mt-1 space-y-1 text-[13px]">
            <Row label="Platform charge" value={`− ${rupees(order.platform_charge)}`} />
          </dl>
          <div className="ml-auto w-72 border-t border-ink-200 mt-2 pt-2 flex justify-between text-base">
            <span className="font-bold">Net to you</span>
            <span className="font-display font-extrabold text-success-600" style={{ fontVariantNumeric: "tabular-nums" }}>
              {rupees(order.net_to_seller)}
            </span>
          </div>

          {/* GST is included in the prices above (tax-inclusive pricing). */}
          {chargesGst && (
            <dl className="ml-auto w-72 mt-3 pt-3 border-t border-ink-100 space-y-1 text-[12px] text-ink-500">
              <Row label="Taxable value" value={rupees(taxableValue)} small />
              {gstRows.map(r => (
                <Row
                  key={r.rate}
                  label={r.rate === 0 ? "GST 0% (nil-rated items)" : `GST ${r.rate}% included`}
                  value={rupees(r.gst)}
                  small
                />
              ))}
            </dl>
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

function Row({ label, value, small }: { label: string; value: string; small?: boolean }) {
  return (
    <div className="flex justify-between">
      <dt className={small ? "text-ink-500" : "text-ink-600"}>{label}</dt>
      <dd className={small ? "" : "font-semibold"} style={{ fontVariantNumeric: "tabular-nums" }}>
        {value}
      </dd>
    </div>
  );
}
