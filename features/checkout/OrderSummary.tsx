"use client";
import Image from "next/image";
import { rupees } from "@/lib/format";
import type { OrderItem, OrderTotals } from "@/features/orders/types";

export function CheckoutOrderSummary({
  items,
  totals
}: {
  items: OrderItem[];
  totals: OrderTotals;
}) {
  return (
    <aside className="bg-white border border-ink-200 rounded-xl p-5 sticky top-24">
      <h3 className="font-display font-extrabold text-base mb-3.5">Order summary</h3>
      <div className="flex flex-col gap-2.5 mb-3.5">
        {items.map(it => (
          <div key={it.product_id} className="flex gap-2.5 text-[13px]">
            <div className="w-11 h-11 bg-[var(--bg-page)] rounded-md flex items-center justify-center shrink-0 overflow-hidden">
              {it.image && (
                <Image src={it.image} alt={it.name} width={32} height={32} className="object-contain" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold leading-snug line-clamp-2">{it.name}</div>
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
        <Row label="GST (18%)" value={rupees(totals.tax)} />
        <Row
          label="Delivery"
          value={totals.delivery_fee === 0 ? "FREE" : rupees(totals.delivery_fee)}
          accent={totals.delivery_fee === 0 ? "success" : undefined}
        />
      </dl>
      <div className="border-t border-ink-100 mt-3 pt-3 flex justify-between items-baseline">
        <span className="font-bold text-[15px]">Total</span>
        <span
          className="font-display font-extrabold text-success-600 text-2xl tracking-tight"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {rupees(totals.total)}
        </span>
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
