import { Barcode } from "@/components/Barcode";
import { rupees } from "@/lib/format";
import { COMPANY } from "@/lib/company";
import { GST_RATE } from "@/lib/pricing";
import type { SellerShippingLabel } from "../labels";

const GST_PCT = Math.round(GST_RATE * 100);
const tnum = { fontVariantNumeric: "tabular-nums" as const };

/**
 * One parcel's shipping label.
 *
 * Built for a laser printer, not a screen: every rule is a real border and
 * every emphasis is weight or size, never a background fill — browsers print
 * with backgrounds off by default, so a label that leans on a dark fill for
 * its COD amount comes out of the printer blank where it matters most.
 *
 * The reading order is the order a courier and a packer need it in: destination
 * first and largest, then the payment instruction, then the scannable code,
 * then the contents, and the money breakdown last.
 */
export function ShippingLabel({ label, heading = "Shipping label" }: { label: SellerShippingLabel; heading?: string }) {
  const placed = new Date(label.placed_at).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
  const a = label.ship_to;
  const o = label.origin;
  const m = label.money;

  return (
    <article className="tk-label bg-white border-2 border-ink-900 rounded-sm overflow-hidden flex flex-col">
      {/* Masthead — who shipped it and which order it belongs to. */}
      <div className="flex items-stretch border-b-2 border-ink-900">
        <div className="px-3 py-2 flex-1">
          <div className="font-display font-extrabold text-lg leading-none text-navy-800">
            <span className="text-orange-500">tweek</span>art
          </div>
          <div className="text-[9px] text-ink-600 mt-0.5 leading-tight">{COMPANY.legalName}</div>
        </div>
        <div className="px-3 py-2 border-l border-ink-300 text-right">
          <div className="text-[9px] font-extrabold uppercase tracking-widest text-ink-600">{heading}</div>
          <div className="font-mono font-bold text-sm leading-tight mt-0.5">{label.order_no}</div>
          <div className="text-[9px] text-ink-600">Placed {placed}</div>
        </div>
      </div>

      {/* Destination + payment instruction, side by side. */}
      <div className="flex border-b-2 border-ink-900">
        <div className="flex-1 px-3 py-2 min-w-0">
          <div className="text-[9px] font-extrabold uppercase tracking-widest text-ink-600">Deliver to</div>
          <div className="font-bold text-[15px] leading-tight mt-1 break-words">{a.name ?? "—"}</div>
          <div className="text-[12px] leading-snug mt-0.5 text-ink-900 break-words">
            {a.line1}
            {a.line2 ? <>, {a.line2}</> : null}
            <br />
            {a.city}
            {a.state ? <>, {a.state}</> : null}
          </div>
          <div className="font-mono font-extrabold text-[17px] leading-none mt-1" style={tnum}>
            {a.pincode ?? "—"}
          </div>
          {a.phone && (
            <div className="text-[11px] text-ink-700 mt-1" style={tnum}>
              Phone {a.phone}
            </div>
          )}
        </div>

        <div className="w-[38%] shrink-0 px-3 py-2 border-l-2 border-ink-900 flex flex-col justify-between">
          <div>
            <div className="text-[9px] font-extrabold uppercase tracking-widest text-ink-600">Payment</div>
            {m.prepaid ? (
              <div className="mt-1 border-2 border-ink-900 rounded-sm px-2 py-1.5 text-center">
                <div className="font-extrabold text-[15px] leading-none tracking-wide">PREPAID</div>
                <div className="text-[9px] text-ink-700 mt-1 leading-tight">Do not collect cash</div>
              </div>
            ) : (
              <div className="mt-1 border-2 border-ink-900 rounded-sm px-2 py-1.5 text-center">
                <div className="text-[9px] font-extrabold uppercase tracking-widest leading-none">Collect (COD)</div>
                <div className="font-display font-extrabold text-[20px] leading-none mt-1" style={tnum}>
                  {rupees(m.amount_to_collect)}
                </div>
              </div>
            )}
          </div>
          <div className="text-[9px] text-ink-700 leading-snug mt-1.5">
            {label.units} {label.units === 1 ? "piece" : "pieces"}
            {label.parcel && (
              <>
                {" · "}
                <span style={tnum}>{label.parcel.weight_kg} kg</span> est.
                <br />
                <span style={tnum}>
                  {label.parcel.length_cm} × {label.parcel.width_cm} × {label.parcel.height_cm} cm
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* The scannable half of the label — the hub reads this, not the text. */}
      <div className="px-3 py-2 border-b border-ink-300">
        <Barcode value={label.order_no} height={40} />
        <div className="font-mono text-[11px] tracking-[0.3em] text-center mt-0.5">{label.order_no}</div>
      </div>

      {/* Contents. */}
      <table className="w-full text-[10px] border-b border-ink-300">
        <thead>
          <tr className="text-[8px] uppercase tracking-widest text-ink-600 border-b border-ink-300">
            <th className="text-left px-3 py-1 font-extrabold">Item</th>
            <th className="text-left px-1 py-1 font-extrabold w-[70px]">SKU</th>
            <th className="text-left px-1 py-1 font-extrabold w-[52px]">HSN</th>
            <th className="text-right px-1 py-1 font-extrabold w-[28px]">Qty</th>
            <th className="text-right px-1 py-1 font-extrabold w-[58px]">Unit</th>
            <th className="text-right px-3 py-1 font-extrabold w-[64px]">Amount</th>
          </tr>
        </thead>
        <tbody>
          {label.items.map(line => (
            <tr key={line.id} className="align-top border-b border-ink-100 last:border-0">
              <td className="px-3 py-1">
                <div className="font-bold leading-tight">{line.product_name}</div>
                {line.variant && <div className="text-ink-600 leading-tight">{line.variant}</div>}
              </td>
              <td className="px-1 py-1 font-mono text-ink-700 break-all">{line.sku ?? "—"}</td>
              <td className="px-1 py-1 font-mono text-ink-700">{line.hsn_code ?? "—"}</td>
              <td className="px-1 py-1 text-right font-bold" style={tnum}>
                {line.qty}
              </td>
              <td className="px-1 py-1 text-right" style={tnum}>
                {rupees(line.unit_price)}
              </td>
              <td className="px-3 py-1 text-right font-bold" style={tnum}>
                {rupees(line.line_total)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Return address + the money breakdown. mt-auto pins this to the foot of
          a fixed-height label so a one-line order and a six-line one still print
          their totals in the same place on the page. */}
      <div className="flex mt-auto">
        <div className="flex-1 px-3 py-2 min-w-0">
          <div className="text-[8px] font-extrabold uppercase tracking-widest text-ink-600">If undelivered, return to</div>
          <div className="font-bold text-[11px] leading-tight mt-0.5 break-words">
            {o.business_name}
            {o.seller_code && <span className="font-mono font-normal text-ink-600"> · {o.seller_code}</span>}
          </div>
          <div className="text-[10px] leading-snug text-ink-700 break-words">
            {o.line1 ? <>{o.line1}<br /></> : null}
            {[o.city, o.state, o.pincode].filter(Boolean).join(", ") || "Pickup address not set"}
          </div>
          {o.gstin && <div className="text-[9px] font-mono text-ink-600 mt-0.5">GSTIN {o.gstin}</div>}
        </div>

        <dl className="w-[38%] shrink-0 px-3 py-2 border-l border-ink-300 text-[10px]">
          <MoneyRow label="Subtotal" value={rupees(m.subtotal)} />
          {m.discount > 0 && <MoneyRow label="Discount" value={`− ${rupees(m.discount)}`} />}
          <MoneyRow label="Delivery charge" value={m.delivery_fee > 0 ? rupees(m.delivery_fee) : "Free"} />
          <div className="flex justify-between border-t-2 border-ink-900 mt-1 pt-1">
            <dt className="font-extrabold text-[11px]">Total</dt>
            <dd className="font-display font-extrabold text-[13px]" style={tnum}>
              {rupees(m.total)}
            </dd>
          </div>
          <MoneyRow label={`Incl. GST ${GST_PCT}%`} value={rupees(m.tax)} muted />
        </dl>
      </div>

      <div className="px-3 pb-1.5 text-[8px] text-ink-500 leading-tight">
        Prices are inclusive of GST.{" "}
        {m.apportioned
          ? "This order ships in more than one parcel; the amounts above cover only the items in this one."
          : "This label covers the full order."}{" "}
        Queries: {COMPANY.supportEmail}
      </div>
    </article>
  );
}

function MoneyRow({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex justify-between leading-snug">
      <dt className={muted ? "text-ink-500 text-[9px]" : "text-ink-700"}>{label}</dt>
      <dd className={muted ? "text-ink-500 text-[9px]" : "font-semibold"} style={tnum}>
        {value}
      </dd>
    </div>
  );
}
