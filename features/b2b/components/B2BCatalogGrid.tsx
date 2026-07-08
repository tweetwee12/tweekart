"use client";
import { useEffect, useState } from "react";
import { useSearchParams, type ReadonlyURLSearchParams } from "next/navigation";
import { B2BStoreCard } from "./B2BStoreCard";
import { B2B_CART_EVENT } from "./B2BCartLink";
import { Pagination } from "@/features/products/components/Pagination";
import type { CatalogProduct } from "../portal";

// Fallback until the first API response reports the server's page size.
const DEFAULT_PAGE_SIZE = 24;

export function B2BCatalogGrid() {
  const sp = useSearchParams();
  const [items, setItems] = useState<CatalogProduct[] | null>(null);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [toast, setToast] = useState<string | null>(null);

  const currentPage = Math.max(1, Number(sp.get("page")) || 1);

  useEffect(() => {
    let cancelled = false;
    setItems(null);
    void (async () => {
      const r = await fetch(`/api/b2b/products?${sp.toString()}`);
      const data = await r.json();
      if (cancelled) return;
      setItems(data.items ?? []);
      setTotal(typeof data.total === "number" ? data.total : (data.items ?? []).length);
      if (typeof data.pageSize === "number" && data.pageSize > 0) setPageSize(data.pageSize);
    })();
    return () => {
      cancelled = true;
    };
  }, [sp]);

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
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[120] bg-navy-800 text-white text-[13px] font-semibold px-4 py-2.5 rounded-md shadow-pop"
        >
          {toast}
        </div>
      )}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 md:gap-4">
        {items.map(p => (
          <B2BStoreCard key={p.id} p={p} onAdd={qty => add(p.id, qty)} />
        ))}
      </div>
      <Pagination
        currentPage={currentPage}
        total={total}
        pageSize={pageSize}
        searchParams={spObject(sp)}
      />
    </div>
  );
}

// Flatten the read-only URLSearchParams into the shape Pagination expects,
// collapsing single-value keys to strings and preserving repeated keys as arrays.
function spObject(sp: ReadonlyURLSearchParams): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(sp.keys())) {
    const all = sp.getAll(key);
    out[key] = all.length > 1 ? all : all[0];
  }
  return out;
}
