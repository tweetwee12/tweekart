"use client";
import Image from "next/image";
import { rupees } from "@/lib/format";
import type { B2BCart } from "../types";

export function B2BOrderSummary({ cart }: { cart: B2BCart }) {
  return (
    <aside className="bg-white border border-ink-200 rounded-xl p-5 sticky top-24">
      <h3 className="font-display font-extrabold text-base mb-3.5">Order summary</h3>
      <ul className="flex flex-col gap-2.5 mb-3.5">
        {cart.lines.map(l => (
          <li key={l.product_id} className="flex gap-2.5 text-[13px]">
            <div className="w-11 h-11 bg-[var(--bg-page)] rounded-md flex items-center justify-center shrink-0 overflow-hidden">
              {l.product?.image && (
                <Image src={l.product.image} alt={l.product.name} width={32} height={32} className="object-contain" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold leading-snug line-clamp-2">{l.product?.name}</div>
              <div className="text-[12px] text-ink-500 mt-0.5" style={{ fontVariantNumeric: "tabular-nums" }}>
                {l.qty} × {rupees(l.unit_price)}
                {l.active_tier ? ` · tier ${l.active_tier.label}` : ""}
              </div>
            </div>
            <div className="font-bold shrink-0" style={{ fontVariantNumeric: "tabular-nums" }}>
              {rupees(l.line_total)}
            </div>
          </li>
        ))}
      </ul>
      <dl className="border-t border-ink-100 pt-3 flex flex-col gap-1.5 text-[13px]">
        <Row label="Subtotal" value={rupees(cart.totals.subtotal)} />
        {/* Each line at its product's own rate (112); the rate shown when they share one. */}
        <Row
          label={cart.totals.gst_rate_pct != null ? `Incl. GST (${cart.totals.gst_rate_pct}%)` : "Incl. GST"}
          value={rupees(cart.totals.tax)}
        />
        <Row label="Delivery" value={cart.totals.delivery_fee === 0 ? "FREE" : rupees(cart.totals.delivery_fee)} />
      </dl>
      <div className="border-t border-ink-100 mt-3 pt-3 flex justify-between items-baseline">
        <span className="font-bold text-[15px]">Total</span>
        <span
          className="font-display font-extrabold text-b2b-500 text-2xl tracking-tight"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {rupees(cart.totals.total)}
        </span>
      </div>
      <p className="text-[11px] text-ink-500 mt-2.5 leading-snug">
        Prices are inclusive of GST; the GST shown is the tax already in the total, at each product&apos;s own rate.
      </p>
    </aside>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-ink-600">{label}</dt>
      <dd className="font-semibold text-ink-900" style={{ fontVariantNumeric: "tabular-nums" }}>
        {value}
      </dd>
    </div>
  );
}
