import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getAuthUserId } from "@/features/cart/server";
import { requireAdmin } from "@/features/admin/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getUserOrderDetail, getInvoiceSellerGroups } from "@/features/orders/server";
import { gstByRate, lineGstPct } from "@/lib/pricing";
import { COMPANY } from "@/lib/company";
import { rupees, variantSummary } from "@/lib/format";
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
  // Only the GST-charging sellers' lines carry any. One row per rate.
  const discountFactor = order.subtotal > 0 ? Math.max(0, order.subtotal - order.discount) / order.subtotal : 1;
  const gstRows = gstByRate(sellerGroups.filter(g => g.chargesGst).flatMap(g => g.lines), discountFactor);
  const gstIncluded = gstRows.reduce((s, r) => s + r.gst, 0);
  // Every seller charging GST: the taxable value is the whole order net of GST,
  // as it always was. Mixed: the tax-invoice items' own taxable value.
  const taxableValue = allChargeGst ? order.total - gstIncluded : gstRows.reduce((s, r) => s + r.taxable, 0);
  const placed = order.placed_at ?? order.created_at;
  const invoiceDate = placed
    ? new Date(placed).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
    : "—";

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
              <div className="font-mono text-sm mt-1">{order.order_no}</div>
              <div className="text-[12px] text-ink-500 mt-0.5">{invoiceDate}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-6 mb-8 text-sm">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600">Bill to</div>
              <div className="mt-1 leading-snug">
                <div className="font-bold">{order.address_snapshot.name}</div>
                <div className="text-ink-700">
                  {order.address_snapshot.line1}
                  {order.address_snapshot.line2 ? `, ${order.address_snapshot.line2}` : ""}
                  <br />
                  {order.address_snapshot.city}, {order.address_snapshot.state} {order.address_snapshot.pincode}
                  <br />
                  {order.address_snapshot.phone}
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
                  <td colSpan={4} className="py-2 px-2 text-[12px]">
                    <span className="font-bold text-ink-700">Sold by {g.sellerName}</span>
                    {g.gstin ? (
                      <span className="text-ink-500"> · GSTIN {g.gstin}</span>
                    ) : (
                      <span className="text-ink-500">
                        {" "}· Not registered under GST{g.enrolmentId ? ` · Enrolment no. ${g.enrolmentId}` : ""}
                      </span>
                    )}
                    {/* Only in a mixed order: when nobody charges GST the title
                        already says "Bill of supply". */}
                    {!g.chargesGst && !allChargeGst && !noneChargeGst && (
                      <span className="ml-1 text-[11px] font-bold px-1.5 py-0.5 rounded-pill bg-ink-100 text-ink-700">BILL OF SUPPLY</span>
                    )}
                    {g.composition && (
                      // The declaration rule 5(1)(g) of the CGST Rules requires
                      // on a composition taxpayer's bill of supply.
                      <div className="text-ink-500 mt-0.5">
                        Composition taxable person, not eligible to collect tax on supplies.
                      </div>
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
              the sellers who may charge it. */}
          {!noneChargeGst && (
            <dl className="ml-auto w-72 mt-3 pt-3 border-t border-ink-100 space-y-1 text-[12px] text-ink-500">
              <Row label={allChargeGst ? "Taxable value" : "Taxable value (tax-invoice items)"} value={rupees(taxableValue)} small />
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
