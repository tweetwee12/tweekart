"use client";
import { Trash2, AlertTriangle } from "lucide-react";
import Link from "next/link";
import type { CartLine } from "../types";
import { useCart } from "../CartProvider";
import { ProductImage } from "@/features/products/components/ProductImage";
import { rupees, variantSummary } from "@/lib/format";

function issueMessage(line: CartLine): { text: string; tone: "warn" | "info" } | null {
  for (const i of line.issues) {
    if (i.kind === "unpublished")
      return { text: "Seller has unpublished this product — can't be checked out", tone: "warn" };
    if (i.kind === "out_of_stock") return { text: "Out of stock", tone: "warn" };
    if (i.kind === "qty_capped") return { text: `Quantity capped at ${i.available} (stock limit)`, tone: "warn" };
    if (i.kind === "price_changed")
      return {
        text: `Price updated · was ${rupees(i.oldPrice)}, now ${rupees(i.newPrice)}`,
        tone: "info"
      };
  }
  return null;
}

export function CartLineItem({ line }: { line: CartLine }) {
  const { updateQty, remove } = useCart();
  const p = line.product;
  if (!p) return null; // deleted lines are pruned in the provider

  const note = issueMessage(line);

  return (
    <div
      className={`flex gap-3.5 py-3.5 border-b border-ink-100 ${
        line.blocks_checkout ? "opacity-70" : ""
      }`}
    >
      <Link
        href={`/products/${p.slug}`}
        className="w-[72px] h-[72px] bg-[var(--bg-page)] rounded-md flex items-center justify-center shrink-0 overflow-hidden"
      >
        <ProductImage src={p.image} alt={p.name} width={56} height={56} className="object-contain" />
      </Link>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 text-[12px] text-ink-500">
          <span>{p.brand}</span>
          {p.condition === "refurbished" && (
            <span className="bg-orange-50 text-orange-700 text-[10px] font-bold px-1.5 py-0.5 rounded">
              REFURBISHED
            </span>
          )}
        </div>
        <Link
          href={`/products/${p.slug}`}
          className="block font-display font-bold text-sm leading-snug mt-0.5 line-clamp-2"
        >
          {p.name}
        </Link>
        {variantSummary(p.variant_attributes) && (
          <div className="text-[12px] font-semibold text-ink-700 mt-0.5">
            {variantSummary(p.variant_attributes)}
          </div>
        )}
        <div className="mt-1.5 flex items-baseline gap-2" style={{ fontVariantNumeric: "tabular-nums" }}>
          <span className="font-display font-extrabold text-success-600 text-sm">{rupees(p.price)}</span>
          {p.mrp > p.price && (
            <span className="text-ink-400 text-[12px] line-through">{rupees(p.mrp)}</span>
          )}
          {line.qty > 1 && !line.blocks_checkout && (
            <span className="text-ink-500 text-[12px] ml-auto">= {rupees(line.line_total)}</span>
          )}
        </div>

        {note && (
          <div
            className={`mt-2 inline-flex items-start gap-1.5 text-[12px] font-semibold px-2 py-1 rounded ${
              note.tone === "warn"
                ? "bg-danger-50 text-danger-700"
                : "bg-warning-50 text-warning-700"
            }`}
          >
            <AlertTriangle size={13} strokeWidth={1.75} className="mt-px shrink-0" />
            <span>{note.text}</span>
          </div>
        )}

        <div className="flex justify-between mt-2 items-center">
          <div className="flex items-center border border-ink-200 rounded overflow-hidden h-8">
            <button
              type="button"
              onClick={() => updateQty(line.product_id, Math.max(0, line.qty - 1), line.variant_id)}
              className="w-8 h-8 text-ink-600 hover:bg-ink-100"
              aria-label="Decrease"
            >
              −
            </button>
            <div
              className="w-8 text-center font-bold text-[13px]"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {line.qty}
            </div>
            <button
              type="button"
              onClick={() => updateQty(line.product_id, line.qty + 1, line.variant_id)}
              disabled={line.blocks_checkout || line.qty >= p.stock}
              className="w-8 h-8 text-ink-600 hover:bg-ink-100 disabled:opacity-40 disabled:cursor-not-allowed"
              aria-label="Increase"
            >
              +
            </button>
          </div>
          <button
            type="button"
            onClick={() => remove(line.product_id, line.variant_id)}
            className="text-ink-500 hover:text-danger-700 text-[12px] font-semibold inline-flex items-center gap-1"
          >
            <Trash2 size={14} strokeWidth={1.75} />
            Remove
          </button>
        </div>
      </div>
    </div>
  );
}
