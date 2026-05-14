"use client";
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Plus, ChevronDown, Minus } from "lucide-react";
import { rupees } from "@/lib/format";
import { findActiveTier, formatTierRange } from "../pricing";
import type { CatalogProduct } from "../portal";

export function B2BProductCard({
  p,
  initialQty,
  onAdd
}: {
  p: CatalogProduct;
  initialQty?: number;
  onAdd: (qty: number) => Promise<void>;
}) {
  const [qty, setQty] = useState<number>(initialQty ?? p.moq ?? 1);
  const [expand, setExpand] = useState(false);
  const [pending, setPending] = useState(false);

  const active = findActiveTier(p.tiers, qty);
  const belowMoq = qty < p.moq;
  const canAdd = !!active && !belowMoq && qty <= p.stock;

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
    <article className="bg-white border border-ink-200 rounded-lg overflow-hidden flex flex-col">
      <Link
        href={`/products/${p.slug}`}
        className="block relative aspect-[1/0.85] bg-[var(--bg-page)] flex items-center justify-center"
      >
        <span className="absolute top-2.5 left-2.5 bg-b2b-500 text-white text-[10px] font-extrabold px-2 py-0.5 rounded-pill">
          B2B
        </span>
        {p.condition === "refurbished" && (
          <span className="absolute top-2.5 right-2.5 bg-orange-50 text-orange-700 text-[10px] font-bold px-2 py-0.5 rounded-pill">
            REFURBISHED
          </span>
        )}
        {p.image && (
          <Image src={p.image} alt={p.name} width={220} height={180} className="object-contain w-auto h-[60%]" />
        )}
      </Link>

      <div className="p-3.5 flex flex-col gap-1.5 flex-1">
        <span className="text-[11px] text-ink-500 font-semibold uppercase tracking-wider">{p.brand}</span>
        <Link
          href={`/products/${p.slug}`}
          className="font-display font-bold text-sm leading-snug line-clamp-2 min-h-[36px] hover:text-b2b-500"
        >
          {p.name}
        </Link>

        <div className="flex items-baseline gap-2 mt-1" style={{ fontVariantNumeric: "tabular-nums" }}>
          {active ? (
            <>
              <span className="font-display font-extrabold text-success-600 text-lg">{rupees(active.unit_price)}</span>
              <span className="text-[11px] text-ink-500">/unit · tier {active.label}</span>
            </>
          ) : (
            <span className="text-[12px] text-danger-700 font-bold">No tier for current qty</span>
          )}
        </div>
        <div className="flex items-center gap-2 text-[11px]">
          <span className="bg-b2b-50 text-b2b-500 font-bold px-2 py-0.5 rounded">MOQ {p.moq}</span>
          {p.stock <= 10 && (
            <span className="text-warning-700 font-semibold">Only {p.stock} in stock</span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setExpand(e => !e)}
          className="text-[12px] text-ink-600 font-semibold inline-flex items-center gap-1 mt-1 hover:text-b2b-500"
          aria-expanded={expand}
        >
          {expand ? "Hide tiers" : "View tier breakdown"}
          <ChevronDown size={12} strokeWidth={1.75} className={`transition-transform ${expand ? "rotate-180" : ""}`} />
        </button>
        {expand && (
          <ul className="bg-[var(--bg-page)] border border-ink-100 rounded-md p-2.5 space-y-1 text-[12px]">
            {p.tiers.length === 0 && <li className="text-danger-700 font-semibold">No tier prices configured</li>}
            {p.tiers.map(t => {
              const isActive = active?.id === t.id;
              return (
                <li
                  key={t.id}
                  className={`flex justify-between ${isActive ? "font-bold text-b2b-500" : "text-ink-700"}`}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  <span>{formatTierRange(t)}</span>
                  <span>{rupees(t.unit_price)}/u</span>
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex items-center gap-2 mt-2.5">
          <div className="flex items-center border border-ink-300 rounded-md overflow-hidden h-9">
            <button
              type="button"
              onClick={() => setQty(q => Math.max(0, q - 1))}
              className="w-8 h-9 text-ink-600 hover:bg-ink-100"
              aria-label="Decrease"
            >
              <Minus size={14} strokeWidth={1.75} className="mx-auto" />
            </button>
            <input
              type="number"
              min={0}
              value={qty}
              onChange={e => setQty(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
              className="w-14 h-9 text-center font-bold text-[13px] bg-transparent outline-none"
              style={{ fontVariantNumeric: "tabular-nums" }}
            />
            <button
              type="button"
              onClick={() => setQty(q => q + 1)}
              className="w-8 h-9 text-ink-600 hover:bg-ink-100"
              aria-label="Increase"
            >
              <Plus size={14} strokeWidth={1.75} className="mx-auto" />
            </button>
          </div>
          <button
            type="button"
            onClick={submit}
            disabled={!canAdd || pending}
            className="flex-1 h-9 px-3 rounded-md bg-b2b-500 text-white text-[13px] font-bold disabled:opacity-50 disabled:cursor-not-allowed hover:bg-navy-800"
          >
            {pending ? "…" : belowMoq ? `Min ${p.moq} units` : "Add to bulk cart"}
          </button>
        </div>
      </div>
    </article>
  );
}
