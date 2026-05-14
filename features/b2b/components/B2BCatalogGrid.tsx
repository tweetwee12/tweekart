"use client";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { B2BProductCard } from "./B2BProductCard";
import type { CatalogProduct } from "../portal";

export function B2BCatalogGrid() {
  const sp = useSearchParams();
  const [items, setItems] = useState<CatalogProduct[] | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const r = await fetch(`/api/b2b/products?${sp.toString()}`);
      const data = await r.json();
      setItems(data.items ?? []);
    })();
  }, [sp]);

  async function add(productId: string, qty: number) {
    const r = await fetch("/api/b2b/cart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ product_id: productId, qty })
    });
    const data = await r.json();
    if (data.ok) {
      setToast("Added to bulk cart");
      setTimeout(() => setToast(null), 2000);
    } else {
      setToast("Couldn't add — try again");
      setTimeout(() => setToast(null), 2500);
    }
  }

  if (items === null) {
    return <div className="text-sm text-ink-500">Loading catalog…</div>;
  }
  if (items.length === 0) {
    return (
      <div className="bg-white border border-ink-200 rounded-lg p-8 text-center text-sm text-ink-500">
        No B2B-eligible products match these filters.
      </div>
    );
  }

  return (
    <div className="relative">
      {toast && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[120] bg-b2b-500 text-white text-[13px] font-semibold px-4 py-2.5 rounded-md shadow-pop"
        >
          {toast}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {items.map(p => (
          <B2BProductCard key={p.id} p={p} onAdd={qty => add(p.id, qty)} />
        ))}
      </div>
    </div>
  );
}
