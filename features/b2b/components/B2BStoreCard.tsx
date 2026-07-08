"use client";
import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Minus, Plus } from "lucide-react";
import { rupees } from "@/lib/format";
import { findActiveTier } from "../pricing";
import type { CatalogProduct } from "../portal";

// Storefront-styled B2B product card. Mirrors features/products/ProductCard's
// look (aspect-square tile, badges, green price, hover lift) but surfaces the
// wholesale unit price + MOQ and keeps an inline bulk-add with a quantity
// stepper (B2B buyers add straight from the grid).
export function B2BStoreCard({
  p,
  onAdd
}: {
  p: CatalogProduct;
  onAdd: (qty: number) => Promise<void>;
}) {
  const [qty, setQty] = useState<number>(p.moq ?? 1);
  const [pending, setPending] = useState(false);

  const active = findActiveTier(p.tiers, qty);
  const belowMoq = qty < p.moq;
  const canAdd = !!active && !belowMoq && qty <= p.stock;
  const lowStock = p.stock > 0 && p.stock <= 3 ? p.stock : null;

  // Static bulk hint (independent of the current qty): the deepest wholesale
  // price on the ladder and the min qty to reach it, so the savings are visible
  // without touching the stepper. Only shown when a real discount band exists.
  const cheapest = p.tiers.length ? p.tiers.reduce((a, b) => (b.unit_price < a.unit_price ? b : a)) : null;
  const dearest = p.tiers.length ? p.tiers.reduce((a, b) => (b.unit_price > a.unit_price ? b : a)) : null;
  const hasBulkSaving = cheapest && dearest && cheapest.unit_price < dearest.unit_price;
  const bulkPct = hasBulkSaving ? Math.round((1 - cheapest.unit_price / dearest.unit_price) * 100) : 0;

  async function submit() {
    if (!canAdd) return;
    setPending(true);
    try {
      await onAdd(qty);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="group flex flex-col bg-white border border-ink-200 rounded-lg overflow-hidden shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all duration-[180ms] ease-tk-out">
      <Link href={`/products/${p.slug}`} className="block relative aspect-square bg-white">
        <div className="absolute top-2.5 left-2.5 z-[1] flex flex-col items-start gap-1.5">
          <span className="bg-navy-800 text-white text-[10px] font-bold px-2 py-0.5 rounded-pill uppercase tracking-wide">
            Wholesale
          </span>
          {p.condition === "refurbished" && (
            <span className="bg-orange-50 text-orange-700 text-[10px] font-bold px-2 py-0.5 rounded-pill">
              REFURBISHED
            </span>
          )}
        </div>
        {p.image && (
          <Image
            src={p.image}
            alt={p.name}
            fill
            sizes="(max-width: 768px) 50vw, 25vw"
            className="object-contain p-4 group-hover:scale-[1.03] transition-transform duration-[180ms] ease-tk-out"
          />
        )}
      </Link>

      <div className="p-3.5 flex flex-col gap-1 flex-1">
        <span className="text-[11px] text-ink-500 font-semibold uppercase tracking-wider">{p.brand}</span>
        <Link
          href={`/products/${p.slug}`}
          className="font-display font-bold text-sm leading-snug line-clamp-2 min-h-[36px] hover:text-orange-600"
        >
          {p.name}
        </Link>

        <div className="mt-1 flex items-baseline gap-2" style={{ fontVariantNumeric: "tabular-nums" }}>
          {active ? (
            <>
              <span className="font-display font-extrabold text-success-600 text-base tracking-tight">
                {rupees(active.unit_price)}
              </span>
              <span className="text-[11px] text-ink-500">/unit</span>
            </>
          ) : (
            <span className="text-[12px] text-danger-700 font-bold">No tier for this qty</span>
          )}
        </div>

        {hasBulkSaving && cheapest && (
          <div className="text-[11px] text-ink-500 mt-0.5 flex items-center gap-1 flex-wrap">
            <span>Bulk</span>
            <span className="font-bold text-success-600">{rupees(cheapest.unit_price)}</span>
            <span>/unit at {cheapest.min_qty}+</span>
            <span className="text-danger-700 font-bold">−{bulkPct}%</span>
          </div>
        )}

        <div className="flex items-center gap-2 text-[11px] mt-0.5">
          <span className="bg-ink-100 text-ink-700 font-bold px-2 py-0.5 rounded">MOQ {p.moq}</span>
          {lowStock != null && <span className="text-warning-700 font-semibold">Only {lowStock} left</span>}
        </div>

        <div className="flex items-center gap-2 mt-auto pt-2.5">
          <div className="flex items-center border border-ink-300 rounded-md overflow-hidden h-9 shrink-0">
            <button
              type="button"
              onClick={() => setQty(q => Math.max(0, q - 1))}
              className="w-8 h-9 text-ink-600 hover:bg-ink-100"
              aria-label="Decrease quantity"
            >
              <Minus size={14} strokeWidth={1.75} className="mx-auto" />
            </button>
            <input
              type="number"
              min={0}
              value={qty}
              onChange={e => setQty(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
              className="w-12 h-9 text-center font-bold text-[13px] bg-transparent outline-none"
              style={{ fontVariantNumeric: "tabular-nums" }}
              aria-label="Quantity"
            />
            <button
              type="button"
              onClick={() => setQty(q => q + 1)}
              className="w-8 h-9 text-ink-600 hover:bg-ink-100"
              aria-label="Increase quantity"
            >
              <Plus size={14} strokeWidth={1.75} className="mx-auto" />
            </button>
          </div>
          <button
            type="button"
            onClick={submit}
            disabled={!canAdd || pending}
            className="flex-1 h-9 px-3 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange disabled:opacity-50 disabled:cursor-not-allowed hover:bg-orange-600"
          >
            {pending ? "…" : belowMoq ? `Min ${p.moq}` : "Add"}
          </button>
        </div>
      </div>
    </div>
  );
}
