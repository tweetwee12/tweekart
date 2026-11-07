import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getAuthUserId } from "@/features/cart/server";
import { requireAdmin } from "@/features/admin/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getUserOrderDetail, getInvoiceSellerGroups } from "@/features/orders/server";
import { listOrderCreditNotes } from "@/features/orders/documents";
import {
  DocumentNumberLine,
  PlaceOfSupply,
  SupplierLines,
  TaxSummaryRows
} from "@/features/orders/components/GstDocumentParts";
import { documentDate, taxSummary } from "@/lib/gst-invoice";
import { stateCodeFromName } from "@/lib/gst-state-codes";
import { lineGstPct } from "@/lib/pricing";
import { COMPANY } from "@/lib/company";
import { istDate, rupees, variantSummary } from "@/lib/format";
import { PrintButton } from "./PrintButton";

export const dynamic = "force-dynamic";
// Personal financial document — never index.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function CustomerInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) redirect("/login?next=/account/orders");
  const { id } = await params;
  let order = await getUserOrderDetail(userId, id);
  let viewedByAdmin = false;
  // Admin → Sales opens invoices too. The role is checked on the server, and
  // the order is then read as its owner's — never on an id from the request.
  if (!order && (await requireAdmin()).ok) {
    const { data } = await supabaseAdmin().from("orders").select("user_id").eq("id", id).maybeSingle();
    if (data?.user_id) {
      order = await getUserOrderDetail(data.user_id as string, id);
      viewedByAdmin = !!order;
    }
  }
  if (!order) notFound();

  const sellerGroups = await getInvoiceSellerGroups(order.id);

  // A seller with no GSTIN, or a composition one, may not charge GST: their part
  // of the order is a BILL OF SUPPLY (migration 102). An order where every
  // seller charges GST keeps exactly the figures it always showed.
  const allChargeGst = sellerGroups.every(g => g.chargesGst);
  const noneChargeGst = sellerGroups.every(g => !g.chargesGst);
  const docTitle = allChargeGst ? "Tax invoice" : noneChargeGst ? "Bill of supply" : "Tax invoice / Bill of supply";

  // Prices are GST-inclusive: the GST shown is the component already contained
  // in the goods, at each line's own rate (frozen when ordered, migration 103;
  // lines from before it read as 18%), after the coupon apportioned by value.
  // Each seller's part is its own invoice (migration 106), so each gets its own
  // summary — CGST + SGST when the seller is in the delivery state, IGST when
  // not (the place of supply of goods that move is where they are delivered).
  const discountFactor = order.subtotal > 0 ? Math.max(0, order.subtotal - order.discount) / order.subtotal : 1;
  const posCode = stateCodeFromName(order.address_snapshot.state);
  const summaries = sellerGroups.map(g => (g.chargesGst ? taxSummary(g.lines, discountFactor, g.stateCode, posCode) : null));
  const placed = order.placed_at ?? order.created_at;
  // India's calendar day. Each seller's invoice carries its own date below.
  const orderDate = placed ? istDate(placed) : "—";
  const creditNotes = await listOrderCreditNotes(order.id);

  return (
    <main className="bg-[var(--bg-page)] min-h-screen">
      <div className="max-w-[800px] mx-auto px-4 md:px-6 py-6">
        <header className="flex items-center justify-between mb-5 print:hidden">
          <Link
            href={viewedByAdmin ? `/admin/orders/${order.id}` : `/account/orders/${order.id}`}
            className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink-600 hover:text-orange-600"
            prefetch={false}
          >
            <ArrowLeft size={14} strokeWidth={2} /> Back to order
          </Link>
          <PrintButton />
        </header>

        {order.status === "pending_payment" && (
          <div className="mb-5 px-4 py-3 rounded-md bg-warning-50 text-warning-700 text-sm font-semibold print:hidden">
            Payment is still pending — this invoice is provisional until the order is paid.
          </div>
        )}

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
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-ink-600">{docTitle}</div>
              {/* Each seller's own number is in their section below; this is the order's. */}
              <div className="text-[12px] text-ink-500 mt-1">Order</div>
              <div className="font-mono text-sm">{order.order_no}</div>
              <div className="text-[12px] text-ink-500 mt-0.5">{orderDate}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-6 mb-8 text-sm">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600">Bill to</div>
              <div className="mt-1 leading-snug">
                {/* A GST invoice for a registered customer (rule 46(e)): their
                    registered name and GSTIN, given at checkout and frozen
                    with the order (lib/gst/buyer-gstin.ts). */}
                {order.address_snapshot.gstin && (
                  <>
                    <div className="font-bold">{order.address_snapshot.business_name ?? order.address_snapshot.name}</div>
                    <div className="text-[12px] font-mono text-ink-800">GSTIN {order.address_snapshot.gstin}</div>
                  </>
                )}
                <div className={order.address_snapshot.gstin ? "text-ink-700" : "font-bold"}>{order.address_snapshot.name}</div>
                <div className="text-ink-700">
                  {order.address_snapshot.line1}
                  {order.address_snapshot.line2 ? `, ${order.address_snapshot.line2}` : ""}
                  <br />
                  {order.address_snapshot.city}, {order.address_snapshot.state} {order.address_snapshot.pincode}
                  <br />
                  {order.address_snapshot.phone}
                </div>
                <div className="mt-1 text-[12px]">
                  <PlaceOfSupply stateCode={posCode} stateName={order.address_snapshot.state} />
                </div>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600">Payment</div>
              <div className="mt-1">
                <div className="font-bold">{order.payment_method === "cod" ? "Cash on delivery" : "Online (Razorpay)"}</div>
                <div className="text-ink-600 capitalize">{order.payment_status}</div>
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
            {sellerGroups.map((g, gi) => (
              <tbody key={gi} className="divide-y divide-ink-100">
                {/* GST belongs to the seller — each group carries its own GSTIN,
                    or says why it is a bill of supply (migration 102). */}
                <tr className="bg-[var(--bg-page)]">
                  <td colSpan={4} className="py-2 px-2 text-[12px] leading-snug">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Sold by</span>
                      {/* Only in a mixed order: when nobody charges GST the title
                          already says "Bill of supply". */}
                      {!g.chargesGst && !allChargeGst && !noneChargeGst && (
                        <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-pill bg-ink-100 text-ink-700">BILL OF SUPPLY</span>
                      )}
                    </div>
                    <SupplierLines
                      name={g.sellerName}
                      address={g.address}
                      gstin={g.gstin}
                      enrolmentId={g.enrolmentId}
                      composition={g.composition}
                    />
                    {g.sellerId && (
                      <DocumentNumberLine
                        chargesGst={g.chargesGst}
                        number={g.invoiceNo}
                        date={g.invoiceDate}
                        cancelled={g.parcelStatus === "cancelled"}
                      />
                    )}
                  </td>
                </tr>
                {g.lines.map(it => (
                  // The variant belongs in the key: two sizes of one product are
                  // two lines that share a product_id and a name.
                  <tr key={`${it.product_id ?? ""}|${it.name}|${variantSummary(it.variant_attributes) ?? ""}`}>
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold">{it.name}</div>
                      {variantSummary(it.variant_attributes) && (
                        /* Darker than the rest of the sub-line: the size is part
                           of what was billed, not a footnote about it. */
                        <div className="text-[12px] font-semibold text-ink-700">
                          {variantSummary(it.variant_attributes)}
                        </div>
                      )}
                      <div className="text-[12px] text-ink-500">
                        {it.brand ? `${it.brand} · ` : ""}
                        {it.condition === "refurbished" ? "Refurbished" : "New"}
                      </div>
                      {(it.hsn || g.chargesGst) && (
                        <div className="text-[11px] text-ink-500 font-mono">
                          {[it.hsn ? `HSN ${it.hsn}` : null, g.chargesGst ? `GST ${lineGstPct(it.gst_rate_pct)}%` : null]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right" style={{ fontVariantNumeric: "tabular-nums" }}>
                      {it.qty}
                    </td>
                    <td className="py-2.5 px-3 text-right" style={{ fontVariantNumeric: "tabular-nums" }}>
                      {rupees(it.unit_price)}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>
                      {rupees(it.line_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>

          <dl className="mt-4 ml-auto w-72 space-y-1 text-sm">
            <Row label="Subtotal" value={rupees(order.subtotal)} />
            {order.discount > 0 && <Row label="Discount" value={`− ${rupees(order.discount)}`} />}
            <Row label="Delivery" value={order.delivery_fee === 0 ? "FREE" : rupees(order.delivery_fee)} />
          </dl>
          <div className="ml-auto w-72 border-t border-ink-200 mt-2 pt-2 flex justify-between text-base">
            <span className="font-bold">Total</span>
            <span
              className="font-display font-extrabold text-success-600"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {rupees(order.total)}
            </span>
          </div>

          {/* GST is included in the prices above (tax-inclusive pricing), for
              the sellers who may charge it — one summary per seller's invoice,
              goods only, after their share of the coupon. */}
          {sellerGroups.map((g, gi) => {
            const s = summaries[gi];
            if (!s) return null;
            return (
              <div key={gi} className="ml-auto w-72 mt-3 pt-3 border-t border-ink-100">
                {sellerGroups.length > 1 && (
                  <div className="text-[11px] font-bold text-ink-600 mb-1">
                    {g.sellerName}
                    {g.invoiceNo ? ` · ${g.invoiceNo}` : ""}
                  </div>
                )}
                <TaxSummaryRows summary={s} />
              </div>
            );
          })}

          {creditNotes.length > 0 && (
            <div className="mt-6 text-[12px] print:hidden">
              <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600">Credit notes</div>
              <ul className="mt-1 space-y-0.5">
                {creditNotes.map(cn => (
                  <li key={cn.id}>
                    <Link
                      href={`/orders/${order.id}/credit-notes/${cn.id}`}
                      className="font-mono font-semibold text-ink-700 underline underline-offset-2 hover:text-orange-600"
                      prefetch={false}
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
            {noneChargeGst
              ? "No GST is charged: the seller is not registered under GST, or is a composition taxpayer."
              : allChargeGst
                ? "Prices are inclusive of GST."
                : "Prices are inclusive of GST for items on a tax invoice. Items marked bill of supply carry no GST."}{" "}
            This is a system-generated document and needs no signature. For queries email
            {" "}{COMPANY.supportEmail} citing order {order.order_no}.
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
