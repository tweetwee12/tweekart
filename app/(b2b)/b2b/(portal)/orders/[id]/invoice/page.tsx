import { notFound } from "next/navigation";
import { rupees } from "@/lib/format";
import { requireB2BUser } from "@/features/b2b/auth";
import { getB2BOrder } from "@/features/b2b/checkout";
import { COMPANY } from "@/lib/company";
import { lineGstPct } from "@/lib/pricing";
import { placeOfSupplyLabel, taxSummary } from "@/lib/gst-invoice";
import { stateCodeFromGstin, stateCodeFromName } from "@/lib/gst-state-codes";
import { TaxSummaryRows } from "@/features/orders/components/GstDocumentParts";
import { PrintTrigger } from "./PrintTrigger";

export const dynamic = "force-dynamic";

export default async function B2BInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const auth = await requireB2BUser();
  if (!auth.ok) notFound();
  const { id } = await params;
  const order = await getB2BOrder(auth.userId, id);
  if (!order) notFound();
  // Tweekart is the supplier: its GSTIN's state against the delivery state
  // decides CGST + SGST or IGST; unset or unreadable, the GST stays one figure.
  const posCode = stateCodeFromName(order.address_snapshot.state ?? null);
  const summary = taxSummary(order.items, 1, stateCodeFromGstin(COMPANY.platformGstin), posCode);
  const pos = placeOfSupplyLabel(order.address_snapshot.state);

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between print:hidden">
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Invoice</h1>
        <PrintTrigger />
      </header>

      <article className="bg-white border border-ink-200 rounded-xl p-8 print:border-0 print:p-0">
        <div className="flex justify-between items-start mb-8">
          <div>
            <div className="font-display font-extrabold text-2xl text-navy-800">
              <span className="text-orange-500">tweek</span>art
            </div>
            <p className="text-[12px] text-ink-500 mt-1">
              {COMPANY.legalName}
              {COMPANY.platformGstin ? ` · GSTIN ${COMPANY.platformGstin}` : ""}
            </p>
          </div>
          <div className="text-right">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-ink-600">Tax invoice</div>
            <div className="font-mono text-sm mt-1">{order.order_no}</div>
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
              {/* Rule 46(e): a registered recipient's GSTIN, so they can claim
                  input tax credit. Frozen on the order when it was placed (107). */}
              {order.buyer_gstin && (
                <div className="mt-1 text-ink-700">
                  GSTIN <span className="font-mono">{order.buyer_gstin}</span>
                </div>
              )}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600">Status</div>
            <div className="mt-1 font-bold capitalize">{order.status.replace(/_/g, " ")}</div>
          </div>
        </div>

        <table className="w-full text-sm border-t border-ink-200">
          <thead className="text-[12px] uppercase tracking-wider text-ink-600">
            <tr>
              <th className="text-left py-2 pr-3">Item</th>
              <th className="text-left py-2 px-3">Tier</th>
              <th className="text-right py-2 px-3">Qty</th>
              <th className="text-right py-2 px-3">Unit price</th>
              <th className="text-right py-2 pl-3">Line total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {order.items.map(it => (
              <tr key={it.product_id}>
                <td className="py-2.5 pr-3">
                  <div className="font-semibold">{it.name}</div>
                  <div className="text-[12px] text-ink-500">
                    {it.brand} · {it.condition === "refurbished" ? "Refurbished" : "New"}
                  </div>
                  <div className="text-[11px] text-ink-500 font-mono">
                    {[it.hsn_code ? `HSN ${it.hsn_code}` : null, `GST ${lineGstPct(it.gst_rate_pct)}%`].filter(Boolean).join(" · ")}
                  </div>
                </td>
                <td className="py-2.5 px-3 text-ink-700">{it.tier_label}</td>
                <td className="py-2.5 px-3 text-right" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {it.qty}
                </td>
                <td className="py-2.5 px-3 text-right" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {rupees(it.unit_price)}
                </td>
                <td
                  className="py-2.5 pl-3 text-right font-bold"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {rupees(it.line_total)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="mt-4 ml-auto w-72 space-y-1 text-sm">
          <Row label="Subtotal" value={rupees(order.totals.subtotal)} />
          <Row label="Incl. GST" value={rupees(order.totals.tax)} />
          <Row label="Delivery" value={order.totals.delivery_fee === 0 ? "FREE" : rupees(order.totals.delivery_fee)} />
        </dl>
        <div className="ml-auto w-72 border-t border-ink-200 mt-2 pt-2 flex justify-between text-base">
          <span className="font-bold">Total</span>
          <span
            className="font-display font-extrabold text-b2b-500"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {rupees(order.totals.total)}
          </span>
        </div>

        {/* GST is included in the prices above; split by rate and head. */}
        <div className="ml-auto w-72 mt-3 pt-3 border-t border-ink-100">
          {pos && <p className="text-[12px] text-ink-500 mb-1">Place of supply: {pos}</p>}
          <TaxSummaryRows summary={summary} />
        </div>

        <p className="text-[11px] text-ink-500 mt-8 print:mt-12">
          This is a system-generated invoice. For queries email business@tweekart.in citing order {order.order_no}.
        </p>
      </article>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-ink-600">{label}</dt>
      <dd className="font-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>{value}</dd>
    </div>
  );
}
