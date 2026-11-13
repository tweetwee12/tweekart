"use client";
import { useState } from "react";
import Image from "next/image";
import { ChevronDown } from "lucide-react";
import { rupees, variantSummary } from "@/lib/format";
import { inr2, type CheckoutTaxSplit } from "@/lib/gst-invoice";
import type { OrderItem, OrderTotals } from "@/features/orders/types";

export function CheckoutOrderSummary({
  items,
  totals,
  deliveryPending = false,
  parcels = 0,
  taxSplit,
  className = ""
}: {
  items: OrderItem[];
  totals: OrderTotals;
  /** No address yet, so the courier charge is still to be worked out (067). */
  deliveryPending?: boolean;
  /** One parcel per seller; each is charged at its own courier rate. */
  parcels?: number;
  /** The GST line's rate and its CGST + SGST / IGST split (checkoutTaxSplit). */
  taxSplit?: CheckoutTaxSplit;
  className?: string;
}) {
  // On mobile the summary is collapsible (total stays visible in the header);
  // on desktop it's always expanded in the sticky rail.
  const [open, setOpen] = useState(false);

  return (
    <aside className={`bg-white border border-ink-200 rounded-xl p-5 lg:sticky lg:top-24 ${className}`}>
      {/* Mobile header — tap to expand the breakdown. */}
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className="lg:hidden w-full flex items-center justify-between gap-3"
      >
        <span className="font-display font-extrabold text-base">Order summary</span>
        <span className="flex items-center gap-2">
          <span
            className="font-display font-extrabold text-success-600 text-xl tracking-tight"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {rupees(totals.total)}
          </span>
          <ChevronDown
            size={18}
            strokeWidth={2}
            className={`text-ink-500 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </span>
      </button>

      {/* Desktop heading. */}
      <h3 className="hidden lg:block font-display font-extrabold text-base mb-3.5">Order summary</h3>

      <div className={`${open ? "block mt-4" : "hidden"} lg:block lg:mt-0`}>
        <div className="flex flex-col gap-2.5 mb-3.5">
          {items.map(it => (
            // Variant in the key: the same product in two sizes is two lines.
            <div key={`${it.product_id}|${it.variant_id ?? ""}`} className="flex gap-2.5 text-[13px]">
              <div className="w-11 h-11 bg-[var(--bg-page)] rounded-md flex items-center justify-center shrink-0 overflow-hidden">
                {it.image && (
                  <Image src={it.image} alt={it.name} width={32} height={32} className="object-contain" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold leading-snug line-clamp-2">{it.name}</div>
                {variantSummary(it.variant_attributes) && (
                  <div className="text-[12px] font-semibold text-ink-700">
                    {variantSummary(it.variant_attributes)}
                  </div>
                )}
                <div className="text-[12px] text-ink-500 mt-0.5">
                  Qty {it.qty} · {rupees(it.unit_price)}
                </div>
              </div>
              <div className="font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>
                {rupees(it.line_total)}
              </div>
            </div>
          ))}
        </div>
        <dl className="border-t border-ink-100 pt-3 flex flex-col gap-1.5 text-[13px]">
          <Row label="Subtotal" value={rupees(totals.subtotal)} />
          {totals.discount > 0 && <Row label="Discount" value={`−${rupees(totals.discount)}`} accent="success" />}
          {/* Prices include GST; shown for information, not added to the total. */}
          <GstRows tax={totals.tax} split={taxSplit} />
          <Row
            label={parcels > 1 ? `Delivery · ${parcels} parcels` : "Delivery"}
            value={deliveryPending ? "Added after address" : totals.delivery_fee === 0 ? "FREE" : rupees(totals.delivery_fee)}
            accent={!deliveryPending && totals.delivery_fee === 0 ? "success" : undefined}
          />
        </dl>
        {/* Total row — desktop only; mobile shows it in the header above. */}
        <div className="hidden lg:flex border-t border-ink-100 mt-3 pt-3 justify-between items-baseline">
          <span className="font-bold text-[15px]">Total</span>
          <span
            className="font-display font-extrabold text-success-600 text-2xl tracking-tight"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {rupees(totals.total)}
          </span>
        </div>
      </div>
    </aside>
  );
}

/**
 * The GST inside the prices: labelled with its rate when every line shares one
 * (lines are taxed per product since migration 103, so 18% is not a given),
 * and split into CGST + SGST or IGST once the delivery state is known — what
 * the sellers' invoices will show. A basket only from sellers who charge no GST
 * (no GSTIN, or composition) says so rather than showing "GST ₹0".
 */
function GstRows({ tax, split }: { tax: number; split?: CheckoutTaxSplit }) {
  if (split?.no_gst) return <Row label="GST" value="Not charged" />;
  const label = split && split.rate_pct !== null ? `Incl. GST (${split.rate_pct}%)` : "Incl. GST";
  const heads: Array<[string, number]> = split
    ? ([
        ["CGST", split.cgst],
        ["SGST", split.sgst],
        ["IGST", split.igst]
      ] as Array<[string, number]>).filter(([, v]) => v > 0)
    : [];
  // A seller whose state can't be told keeps their GST as one figure, so the
  // heads shown still add up to the line above.
  if (heads.length > 0 && split && split.unsplit > 0) heads.push(["Other GST", split.unsplit]);
  return (
    <>
      <Row label={label} value={rupees(tax)} />
      {heads.map(([head, value]) => (
        <div key={head} className="flex justify-between pl-3 text-[12px]">
          <dt className="text-ink-500">{head}</dt>
          <dd className="text-ink-600" style={{ fontVariantNumeric: "tabular-nums" }}>
            {inr2(value)}
          </dd>
        </div>
      ))}
    </>
  );
}

function Row({ label, value, accent }: { label: string; value: string; accent?: "success" }) {
  return (
    <div className="flex justify-between">
      <dt className="text-ink-600">{label}</dt>
      <dd
        className={`font-semibold ${accent === "success" ? "text-success-700" : "text-ink-900"}`}
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {value}
      </dd>
    </div>
  );
}
