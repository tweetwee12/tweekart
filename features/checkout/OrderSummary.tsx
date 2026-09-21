"use client";
import { useState } from "react";
import Image from "next/image";
import { ChevronDown } from "lucide-react";
import { rupees, variantSummary } from "@/lib/format";
import type { OrderItem, OrderTotals } from "@/features/orders/types";

export function CheckoutOrderSummary({
  items,
  totals,
  deliveryPending = false,
  parcels = 0,
  className = ""
}: {
  items: OrderItem[];
  totals: OrderTotals;
  /** No address yet, so the courier charge is still to be worked out (067). */
  deliveryPending?: boolean;
  /** One parcel per seller; each is charged at its own courier rate. */
  parcels?: number;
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
          <Row label="Incl. GST (18%)" value={rupees(totals.tax)} />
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
