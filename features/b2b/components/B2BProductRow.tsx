"use client";
import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { ProductScroller } from "@/features/cms/components/ProductScroller";
import { B2BStoreCard } from "./B2BStoreCard";
import { B2B_CART_EVENT } from "./B2BCartLink";
import type { CatalogProduct } from "../portal";

// Storefront-style product row for the B2B home: eyebrow + title + "View all",
// a horizontal scroller of B2BStoreCards. Adds go straight to the bulk cart and
// notify the nav badge (same behaviour as the catalog grid).
export function B2BProductRow({
  title,
  eyebrow,
  viewAllHref,
  products
}: {
  title: string;
  eyebrow?: string;
  viewAllHref?: string;
  products: CatalogProduct[];
}) {
  const [toast, setToast] = useState<string | null>(null);

  async function add(productId: string, qty: number) {
    const r = await fetch("/api/b2b/cart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ product_id: productId, qty })
    });
    const data = await r.json();
    if (data.ok) {
      const count = Array.isArray(data.cart?.lines) ? data.cart.lines.length : undefined;
      window.dispatchEvent(new CustomEvent(B2B_CART_EVENT, { detail: { count } }));
      setToast("Added to bulk cart");
      setTimeout(() => setToast(null), 2000);
    } else {
      setToast("Couldn't add — try again");
      setTimeout(() => setToast(null), 2500);
    }
  }

  if (products.length === 0) return null;

  return (
    <section className="max-w-[1280px] mx-auto px-4 md:px-6 mt-12">
      {toast && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[120] bg-navy-800 text-white text-[13px] font-semibold px-4 py-2.5 rounded-md shadow-pop"
        >
          {toast}
        </div>
      )}
      <div className="flex items-baseline justify-between mb-4">
        <div>
          {eyebrow && (
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-orange-600">{eyebrow}</div>
          )}
          <h2 className="font-display font-extrabold text-2xl tracking-tight mt-1">{title}</h2>
        </div>
        {viewAllHref && (
          <Link
            href={viewAllHref}
            className="text-[13px] font-bold text-orange-600 inline-flex items-center gap-1 hover:text-orange-700"
          >
            View all
            <ChevronRight size={14} strokeWidth={1.75} />
          </Link>
        )}
      </div>
      <ProductScroller>
        {products.map(p => (
          <div key={p.id} className="snap-start shrink-0 w-[210px] sm:w-[230px] md:w-[240px]">
            <B2BStoreCard p={p} onAdd={qty => add(p.id, qty)} />
          </div>
        ))}
      </ProductScroller>
    </section>
  );
}
