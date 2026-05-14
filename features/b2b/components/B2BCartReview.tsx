"use client";
import Image from "next/image";
import Link from "next/link";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { rupees } from "@/lib/format";
import { TierLadder } from "./TierLadder";
import type { B2BCart, B2BLine } from "../types";

function lineNotice(line: B2BLine): { text: string; tone: "warn" | "info" } | null {
  for (const i of line.issues) {
    if (i.kind === "unavailable") {
      if (i.reason === "not_b2b") return { text: "Not available for B2B purchase", tone: "warn" };
      if (i.reason === "deleted") return { text: "Product was removed", tone: "warn" };
      if (i.reason === "unpublished") return { text: "Seller has unpublished this product", tone: "warn" };
      if (i.reason === "out_of_stock") return { text: "Out of stock", tone: "warn" };
    }
    if (i.kind === "below_moq") return { text: `Minimum order is ${i.moq} units`, tone: "warn" };
    if (i.kind === "no_matching_tier") return { text: "No tier price for this quantity", tone: "warn" };
    if (i.kind === "qty_capped") return { text: `Only ${i.available} in stock`, tone: "info" };
  }
  return null;
}

export function B2BCartReview({
  cart,
  onSetQty,
  onContinue
}: {
  cart: B2BCart;
  onSetQty: (productId: string, qty: number) => void;
  onContinue: () => void;
}) {
  if (cart.lines.length === 0) {
    return (
      <section className="bg-white border border-ink-200 rounded-xl p-8 text-center">
        <h2 className="font-display font-extrabold text-lg">No items in your bulk cart.</h2>
        <p className="text-sm text-ink-500 mt-1">Browse B2B-eligible products to start an order.</p>
        <Link
          href="/b2b/products"
          className="inline-flex items-center gap-2 mt-4 h-11 px-5 rounded-md bg-b2b-500 text-white font-semibold hover:bg-navy-800"
        >
          Browse B2B catalogue
          <ArrowRight size={16} strokeWidth={1.75} />
        </Link>
      </section>
    );
  }

  return (
    <section className="bg-white border border-ink-200 rounded-xl p-6">
      <h2 className="font-display font-extrabold text-lg mb-4">Bulk cart</h2>
      <ul className="divide-y divide-ink-100">
        {cart.lines.map(line => (
          <li key={line.product_id} className={`py-4 ${line.blocks_checkout ? "opacity-80" : ""}`}>
            <div className="flex gap-4">
              <Link
                href={line.product ? `/products/${line.product.slug}` : "#"}
                className="w-16 h-16 bg-[var(--bg-page)] rounded-md flex items-center justify-center shrink-0 overflow-hidden"
              >
                {line.product?.image && (
                  <Image src={line.product.image} alt={line.product.name} width={52} height={52} className="object-contain" />
                )}
              </Link>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 text-[12px] text-ink-500">
                  <span>{line.product?.brand}</span>
                  {line.product?.condition === "refurbished" && (
                    <span className="bg-orange-50 text-orange-700 text-[10px] font-bold px-1.5 py-0.5 rounded">
                      REFURBISHED
                    </span>
                  )}
                  <span className="bg-b2b-50 text-b2b-500 text-[10px] font-bold px-1.5 py-0.5 rounded">B2B</span>
                </div>
                <div className="font-display font-bold text-sm mt-0.5">{line.product?.name}</div>

                {line.product && (
                  <div className="mt-2">
                    <TierLadder tiers={line.product.tiers} activeId={line.active_tier?.id ?? null} />
                  </div>
                )}

                <div className="flex items-center gap-3 mt-3">
                  <div className="flex items-center border border-ink-300 rounded-md overflow-hidden h-9">
                    <button
                      type="button"
                      onClick={() => onSetQty(line.product_id, Math.max(0, line.qty - 1))}
                      className="w-9 h-9 text-ink-600 hover:bg-ink-100"
                      aria-label="Decrease"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={0}
                      value={line.qty}
                      onChange={e => {
                        const n = Math.max(0, Math.floor(Number(e.target.value) || 0));
                        onSetQty(line.product_id, n);
                      }}
                      className="w-16 h-9 text-center font-bold text-sm bg-transparent outline-none"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    />
                    <button
                      type="button"
                      onClick={() => onSetQty(line.product_id, line.qty + 1)}
                      className="w-9 h-9 text-ink-600 hover:bg-ink-100"
                      aria-label="Increase"
                    >
                      +
                    </button>
                  </div>
                  <span className="text-[12px] text-ink-500">MOQ {line.product?.moq ?? 1}</span>
                  <div className="ml-auto text-right">
                    {line.active_tier ? (
                      <>
                        <div className="text-[12px] text-ink-500">
                          {rupees(line.unit_price)}/unit · tier {line.active_tier.label}
                        </div>
                        <div
                          className="font-display font-extrabold text-success-600 text-base"
                          style={{ fontVariantNumeric: "tabular-nums" }}
                        >
                          {rupees(line.line_total)}
                        </div>
                      </>
                    ) : (
                      <div className="text-[12px] text-danger-700 font-semibold">No tier applies</div>
                    )}
                  </div>
                </div>

                {lineNotice(line) && (
                  <div
                    className={`mt-2.5 inline-flex items-start gap-1.5 text-[12px] font-semibold px-2 py-1 rounded ${
                      lineNotice(line)!.tone === "warn"
                        ? "bg-danger-50 text-danger-700"
                        : "bg-warning-50 text-warning-700"
                    }`}
                  >
                    <AlertTriangle size={13} strokeWidth={1.75} className="mt-px shrink-0" />
                    {lineNotice(line)!.text}
                  </div>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>

      <button
        type="button"
        onClick={onContinue}
        disabled={!cart.can_checkout}
        className="mt-5 h-12 px-5 rounded-md bg-b2b-500 text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2 hover:bg-navy-800 transition-colors"
      >
        {cart.can_checkout ? "Continue to address" : "Resolve issues to continue"}
        {cart.can_checkout && <ArrowRight size={16} strokeWidth={1.75} />}
      </button>
    </section>
  );
}
